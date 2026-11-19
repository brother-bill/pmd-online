import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { foliageMaterials, foliageUniforms, stylize } from './camp-3d-materials';

/** The foliage's materials (ticket #3338): opaque, with the wind and the rim light. */

/** Run a material's `onBeforeCompile` over Lambert's own shaders, as the renderer would. */
function compiled(material: THREE.Material): THREE.WebGLProgramParametersWithUniforms {
    const shader = {
        uniforms: {} as Record<string, THREE.IUniform>,
        vertexShader: THREE.ShaderLib.lambert.vertexShader,
        fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
    } as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader;
}

describe('stylize', () => {
    it('adds the wind after three\'s begin_vertex, reading sway and the instance\'s place', () => {
        const uniforms = foliageUniforms();
        const shader = compiled(stylize(new THREE.MeshLambertMaterial(), uniforms, { amp: 0.06, rim: 0.55, key: 'leaves' }));
        expect(shader.vertexShader).toContain('attribute float sway;');
        expect(shader.vertexShader).toMatch(/#include <begin_vertex>[\s\S]*windW = sway \* uAmp \* uWind \* gust;/);
        expect(shader.vertexShader).toContain('windBase += instanceMatrix[3].xyz;');
        // The gust the flower models read on the CPU (`campWindGust`): the same numbers, the slice's own.
        expect(shader.vertexShader).toContain('float gust = 0.65 + 0.35 * sin(uTime * 0.55 + windBase.x * 0.06 + windBase.z * 0.04);');
        expect(shader.fragmentShader).toContain('outgoingLight += uRim * uRimK * rimFres * diffuseColor.rgb;');
        expect(shader.fragmentShader).toContain('#include <opaque_fragment>');
        // One scene's clock, wind and rim, shared by every material it stylizes.
        expect(shader.uniforms['uTime']).toBe(uniforms.uTime);
        expect(shader.uniforms['uWind']).toBe(uniforms.uWind);
        expect(shader.uniforms['uAmp'].value).toBe(0.06);
        expect(shader.uniforms['uRimK'].value).toBe(0.55);
    });

    it('adds no rim light without a rim', () => {
        const shader = compiled(stylize(new THREE.MeshLambertMaterial(), foliageUniforms(), { amp: 0.05, key: 'bark' }));
        expect(shader.fragmentShader).not.toContain('uRimK');
        expect(shader.fragmentShader).toContain('#include <opaque_fragment>');
    });

    it('fades what crowds the lens or hides the leader by discarding against a dither, never by blending (owner 2026-11-04)', () => {
        const uniforms = foliageUniforms();
        const material = stylize(new THREE.MeshLambertMaterial(), uniforms, { amp: 0.05, key: 'bark' });
        const shader = compiled(material);
        // The fragment's world point, wind and instance included, after three's own projection.
        expect(shader.vertexShader).toMatch(/#include <project_vertex>[\s\S]*fadeAt = instanceMatrix \* fadeAt;[\s\S]*vFadeWorld = /);
        // Near the lens, and in the capsule from the lens to the focus.
        expect(shader.fragmentShader).toMatch(/#include <clipping_planes_fragment>\s*if \(uFadeOn > 0\.5\)/);
        expect(shader.fragmentShader).toContain('distance(vFadeWorld, cameraPosition)');
        expect(shader.fragmentShader).toContain('uFocus - cameraPosition');
        expect(shader.fragmentShader).toContain('discard;');
        expect(shader.uniforms['uFocus']).toBe(uniforms.uFocus);
        expect(shader.uniforms['uFadeOn']).toBe(uniforms.uFadeOn);
        // Off until a scene turns it on, and the material stays opaque.
        expect(uniforms.uFadeOn.value).toBe(0);
        expect(material.transparent).toBe(false);
    });

    it('names each program by its wind and rim', () => {
        const a = stylize(new THREE.MeshLambertMaterial(), foliageUniforms(), { amp: 1, rim: 0.25, key: 'grass' });
        const b = stylize(new THREE.MeshLambertMaterial(), foliageUniforms(), { amp: 0.6, rim: 0.2, key: 'plants' });
        expect(a.customProgramCacheKey()).not.toBe(b.customProgramCacheKey());
    });
});

describe('foliageMaterials', () => {
    it('are all opaque: the leaves cut out with alphaTest, never sorted as transparent', () => {
        const texture = new THREE.Texture();
        const materials = foliageMaterials(foliageUniforms(), texture);
        for (const material of materials.all) {
            expect(material.transparent).toBe(false);
            expect(material.depthWrite).toBe(true);
            expect(material.vertexColors).toBe(true);
        }
        expect(materials.leaves.alphaTest).toBe(CAMP_3D.forest.alphaTest);
        expect(materials.leaves.alphaToCoverage).toBe(true);
        expect(materials.leaves.map).toBe(texture);
        materials.dispose();
    });
});
