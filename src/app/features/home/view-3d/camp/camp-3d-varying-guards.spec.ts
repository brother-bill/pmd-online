import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { VERTEX_COLOR_MAX } from '../../../../shared/lib/three/varying-domain';
import { patchBladeShader } from './camp-3d-blade-grass';
import { CampFire } from './camp-3d-fire-host';
import { campGroundUniforms, patchCampGroundShader } from './camp-3d-ground';
import { patchGroundCoverShader } from './camp-3d-ground-cover';
import { foliageMaterials, foliageUniforms, grassMaterial } from './camp-3d-materials';
import * as Camp3dVfx from './camp-3d-vfx';

/**
 * The camp's guards against one sample far too bright (owner capture
 * 2026-11-27: a white orb for one frame, wherever a pixel of the post
 * chain's half-float target was hot, `bloom-prefilter.ts`).
 *
 * Under the chain's MSAA a sample on a sliver (a blade or a leaf card
 * edge-on to the lens, a ground triangle on a crest) is shaded at the
 * pixel's center, past the triangle, where a varying is extrapolated many
 * times over (`shared/lib/three/varying-domain.ts`). Each shader here reads
 * such a varying inside the range its vertices span. And an ember's point
 * size never divides by a distance near zero.
 */

const lambert = () => ({
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
});

/** Run a material's `onBeforeCompile` over Lambert's own shaders, as the renderer would. */
function compiled(material: THREE.Material): string {
    const shader = lambert() as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader.fragmentShader;
}

/** The fragment shader from `from` on, less every use of `guard`: what still reads the bare varying. */
const bare = (source: string, from: string, guards: readonly string[]) => guards.reduce((text, guard) => text.split(guard).join(''), source.slice(source.indexOf(from)));

describe('the camp\'s varyings, read inside their range', () => {
    it('the foliage: every stylized material reads its vertex color through the clamp', () => {
        const uniforms = foliageUniforms();
        const texture = new THREE.Texture();
        const materials = foliageMaterials(uniforms, texture);
        for (const material of [materials.leaves, materials.bush, materials.conifer, materials.bark, materials.plants, grassMaterial(uniforms)]) {
            const fragment = compiled(material);
            const define = fragment.indexOf('#define vColor pmdVertexColor()');
            expect(define, material.name).toBeGreaterThan(-1);
            expect(fragment.indexOf('#include <color_fragment>')).toBeGreaterThan(define);
            expect(fragment).toContain(`clamp( vColor, 0.0, ${VERTEX_COLOR_MAX.toFixed(1)} )`);
        }
        materials.dispose();
    });

    it('the ground: its two colors and its surface shares, the bump\'s too', () => {
        const shader = lambert();
        patchCampGroundShader(shader, campGroundUniforms());
        const fragment = shader.fragmentShader;
        const define = fragment.indexOf('#define vColor pmdVertexColor()');
        expect(define).toBeGreaterThan(-1);
        expect(fragment.indexOf('vec3 cgColour = mix(vColor.rgb,')).toBeGreaterThan(define);
        expect(fragment).toContain('vec4 cgSurface = clamp(vSurface, 0.0, 1.0);');
        expect(fragment).toContain(`clamp(vDirtColour, 0.0, ${VERTEX_COLOR_MAX.toFixed(4)})`);
        // Past their declarations, neither is read any other way.
        const main = bare(fragment, 'void main()', ['clamp(vSurface, 0.0, 1.0)', `clamp(vDirtColour, 0.0, ${VERTEX_COLOR_MAX.toFixed(4)})`]);
        expect(main).not.toContain('vSurface');
        expect(main).not.toContain('vDirtColour');
        expect(main).toContain('cgSurface.y * 0.9');
    });

    it('the blades: the blade\'s own x and y, for its color and its back-light', () => {
        const shader = lambert();
        patchBladeShader(shader, foliageUniforms());
        const fragment = shader.fragmentShader;
        expect(fragment).toContain('vec2 bgUv = clamp(vBlade, vec2(-1.0, 0.0), vec2(1.0));');
        expect(fragment).toMatch(/\(1\.0 - [\d.]+ \* bgUv\.x \* bgUv\.x\)/);
        expect(fragment).toMatch(/\* bgUv\.y \* pow\(max\(dot\(normalize\(vViewPosition\), -directLight\.direction\), 0\.0\), 2\.0\)/);
        const main = bare(fragment, 'void main()', ['clamp(vBlade, vec2(-1.0, 0.0), vec2(1.0))']);
        expect(main).not.toContain('vBlade.');
        expect(main).not.toMatch(/vBlade\b(?!Colour|Ground|Kind|Fade)/);
    });

    it('the ground cover: a card\'s x and y where they scale its color, and its back-light', () => {
        const shader = lambert();
        patchGroundCoverShader(shader, foliageUniforms());
        const fragment = shader.fragmentShader;
        expect(fragment).toContain('float gcAxIn = min(gcAx, 1.0);');
        expect(fragment).toContain('float gcTIn = clamp(gcT, 0.0, 1.0);');
        expect(fragment).toContain('* clamp(vCoverUp, 0.0, 1.0) * pow(');
        // Every line that scales the color reads the clamped ones; the cut above them reads the card as it is.
        const colors = fragment.slice(fragment.indexOf('vec3 gcC = '), fragment.indexOf('diffuseColor.rgb *= mix(gcC'));
        expect(colors.split('gcTIn').length - 1).toBe(2);
        expect(colors).toContain('(1.0 - 0.2 * gcAxIn * gcAxIn)');
        expect(colors).not.toMatch(/gcT\b(?!In)/);
        expect(colors.split('step(gcAx, 0.08)').join('')).not.toMatch(/gcAx\b(?!In)/);
        expect(fragment.indexOf('if (gcKeep < 0.5) discard;')).toBeLessThan(fragment.indexOf('float gcAxIn'));
    });
});

describe('an ember by the lens', () => {
    it('is sized at no less than its nearest distance, never over a depth near zero', () => {
        const fire = new CampFire(new THREE.Vector3());
        fire.addParticles(Camp3dVfx);
        const embers = fire.group.getObjectByName('camp-3d-fire-embers') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
        const { nearest } = CAMP_3D_VFX.fire.embers;
        expect(embers.material.vertexShader).toContain(`gl_PointSize = uSize * uPx / max(-mv.z, ${nearest.toFixed(2)});`);
        expect(embers.material.vertexShader).not.toMatch(/\/ -mv\.z/);
        // Further off than every camera stop stands from a fire it frames, so no ember in a normal shot changes size.
        expect(nearest).toBeGreaterThan(0.5);
        expect(nearest).toBeLessThanOrEqual(2);
        fire.dispose();
    });
});
