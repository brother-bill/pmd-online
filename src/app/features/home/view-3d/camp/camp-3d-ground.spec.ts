import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';

import { EXTERIOR_ID } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import {
    buildCampGround, CAMP_GROUND_ANCHORS, campGroundDetail, campGroundMaterial, campGroundUniforms, gridLines, patchCampGroundShader,
} from './camp-3d-ground';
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

    it('spreads past the camp\'s surroundings, and still reaches the edge', () => {
        const { near, far } = CAMP_3D.world;
        const lines = gridLines(-110, -10, 10, 110, 0.5, 0.85);
        const gaps = lines.slice(1).map((at, i) => ({ at: Math.max(Math.abs(at), Math.abs(lines[i])) - 10, gap: at - lines[i] }));
        for (const { at, gap } of gaps.filter(row => row.at > 0 && row.at <= near)) expect(gap, String(at)).toBeLessThanOrEqual(0.8501);
        expect(Math.max(...gaps.map(row => row.gap))).toBeLessThanOrEqual(far + 1e-6);
        expect(lines[0]).toBeLessThanOrEqual(-110);
        expect(lines.at(-1)).toBeGreaterThanOrEqual(110);
        expect(lines.length).toBeLessThan(200);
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

    it('carries each vertex\'s colour without the dirt and with it, and what lies there, for the shader', () => {
        const dirt = geometry.getAttribute('aDirtColour');
        const surface = geometry.getAttribute('aSurface') as THREE.BufferAttribute;
        expect(dirt.count).toBe(position.count);
        expect([surface.count, surface.itemSize, surface.normalized, surface.array.constructor]).toEqual([position.count, 4, true, Uint8Array]);
        const bare = new THREE.Color();
        const full = new THREE.Color();
        const shares = { dirt: 0, rock: 0, sand: 0, mud: 0 };
        let onDirt = 0;
        for (let i = 0; i < position.count; i += 97) {
            world.groundPaint(position.getX(i), position.getZ(i), 1 - normal.getY(i), bare, full, shares);
            expect(colour.getX(i)).toBeCloseTo(bare.r, 6);
            expect(dirt.getZ(i)).toBeCloseTo(full.b, 6);
            expect(surface.getX(i)).toBeCloseTo(shares.dirt, 2);
            expect(surface.getW(i)).toBeCloseTo(shares.mud, 2);
            if (shares.dirt > 0.9) onDirt++;
        }
        expect(onDirt).toBeGreaterThan(0);
    });

    it('frees its geometry and material', () => {
        const geometryDispose = vi.spyOn(geometry, 'dispose');
        const materialDispose = vi.spyOn(ground.mesh.material, 'dispose');
        ground.dispose();
        expect(geometryDispose).toHaveBeenCalled();
        expect(materialDispose).toHaveBeenCalled();
    });
});

describe('the ground\'s detail', () => {
    it('patches three\'s Lambert program at every anchor it hangs off, so a three bump that moves one fails here', () => {
        const lambert = THREE.ShaderLib.lambert;
        for (const anchor of CAMP_GROUND_ANCHORS.vertex) expect(lambert.vertexShader).toContain(anchor);
        for (const anchor of CAMP_GROUND_ANCHORS.fragment) expect(lambert.fragmentShader).toContain(anchor);
        const shader = { vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
        const uniforms = campGroundUniforms();
        patchCampGroundShader(shader, uniforms);
        expect(shader.vertexShader).toContain('attribute vec4 aSurface;');
        expect(shader.vertexShader).toContain('vGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
        // The colour chunk is replaced (the two colours mix in its place); the others are kept and added to.
        expect(shader.fragmentShader).not.toContain('#include <color_fragment>');
        expect(shader.fragmentShader).toContain('diffuseColor.rgb *= cgColour;');
        expect(shader.fragmentShader).toContain('#include <normal_fragment_maps>\n');
        expect(shader.fragmentShader).toContain('#if CAMP_GROUND_DETAIL > 1');
        expect(shader.fragmentShader.indexOf('cgColour')).toBeLessThan(shader.fragmentShader.indexOf('#if CAMP_GROUND_DETAIL > 1'));
        expect(shader.uniforms['uGroundFade'].value).toEqual(new THREE.Vector2(CAMP_3D.groundDetail.fadeFrom, CAMP_3D.groundDetail.fadeTo));
        expect(shader.uniforms['uGroundBump']).toBe(uniforms.uGroundBump);
    });

    it('carries a grit octave on every tier, faded by its own screen footprint so it never shimmers (doc 67 §14.11)', () => {
        const lambert = THREE.ShaderLib.lambert;
        const shader = { vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
        patchCampGroundShader(shader, campGroundUniforms());
        const { grainScale, gritPx } = CAMP_3D.groundDetail;
        expect(shader.uniforms['uGroundGrain'].value).toEqual(new THREE.Vector3(grainScale[0], grainScale[1], grainScale[2]));
        // Finer than the grain, and at least gritPx px a cell at the camera's start distance on a 720p frame.
        expect(grainScale[2]).toBeGreaterThan(grainScale[1] * 2);
        const pxPerUnit = 720 / (2 * CAMP_3D.camera.startDistance * Math.tan((CAMP_3D.view.cameraFovDeg / 2) * Math.PI / 180));
        expect(pxPerUnit / grainScale[2]).toBeGreaterThanOrEqual(gritPx);
        // The derivative is taken outside every branch (undefined in non-uniform flow), the grit read only inside one.
        const fragment = shader.fragmentShader;
        const fade = fragment.indexOf('vec2 cgGritPx = fwidth(cgP * uGroundGrain.z);');
        expect(fade).toBeGreaterThan(-1);
        expect(fade).toBeLessThan(fragment.indexOf('if (cgNear > 0.0) {'));
        expect(fragment).toContain('cgGritW > 0.0 ? (cgGrit(cgP) - 0.5) * cgGritW : 0.0');
        // Not behind the desktop define: Low and the software row, which grow no lawn, draw it too.
        expect(fragment.indexOf('cgGrit(cgP)')).toBeLessThan(fragment.indexOf('#if CAMP_GROUND_DETAIL > 1'));
    });

    it('fades out before the hills: from past the camera\'s farthest stand, done well inside the fog', () => {
        const { fadeFrom, fadeTo } = CAMP_3D.groundDetail;
        expect(fadeFrom).toBeGreaterThan(CAMP_3D.camera.maxDistance);
        expect(fadeTo).toBeGreaterThan(fadeFrom);
        expect(fadeTo).toBeLessThan(CAMP_3D.world.size / 2);
    });

    it('draws the grain flat on the phone model tier and bumps it on the desktop ones', () => {
        expect(['software', 'low', 'medium', 'high', 'ultra'].map(p => campGroundDetail(graphicsPreset(p as 'low'))))
            .toEqual([1, 1, 1, 2, 2]);
    });

    it('carries the yard\'s soft edge in its vertices alike on every preset and the software row, reading no texture for it', () => {
        // The patch's own code: what it adds to three's program, never a sampler.
        const lambert = THREE.ShaderLib.lambert;
        const shader = { vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
        patchCampGroundShader(shader, campGroundUniforms());
        const original = new Set([...lambert.vertexShader.split('\n'), ...lambert.fragmentShader.split('\n')]);
        const added = [...shader.vertexShader.split('\n'), ...shader.fragmentShader.split('\n')].filter(line => !original.has(line));
        expect(added.length).toBeGreaterThan(20);
        expect(added.filter(line => /sampler|texture/i.test(line))).toEqual([]);
        for (const uniform of Object.values(campGroundUniforms())) expect(uniform.value).not.toBeInstanceOf(THREE.Texture);
        // The yard's dirt is the same vertex data on every tier: only the detail's define differs.
        const presets = ['software', 'low', 'medium', 'high', 'ultra'] as const;
        const builds = presets.map(p => buildCampGround(world, { size: 20, coarseStep: 2.5, detail: campGroundDetail(graphicsPreset(p)) }));
        const shares = builds.map(b => Array.from(b.mesh.geometry.getAttribute('aSurface').array as Uint8Array));
        for (const share of shares) expect(share).toEqual(shares[0]);
        for (const b of builds) expect(b.mesh.material.map).toBeNull();
        // Every vertex on the yard's true cells is past the shader's crisp half: dirt on every preset.
        const geometry = builds[0].mesh.geometry;
        const pos = geometry.getAttribute('position');
        const surface = geometry.getAttribute('aSurface');
        const { x0, z0, x1, z1 } = world.yard!;
        let on = 0;
        for (let v = 0; v < pos.count; v++) {
            const [x, z] = [pos.getX(v), pos.getZ(v)];
            if (x < x0 || x > x1 || z < z0 || z > z1) continue;
            on++;
            expect(surface.getX(v)).toBeGreaterThan(0.5);
        }
        expect(on).toBeGreaterThan(100);
        for (const b of builds) b.dispose();
    });

    it('changes level by its define, recompiling only on a change, in one cached program key', () => {
        const material = campGroundMaterial(1);
        expect(material.defines).toEqual({ CAMP_GROUND_DETAIL: 1 });
        expect(material.customProgramCacheKey()).toBe('camp-ground');
        material.dispose();
        const ground = buildCampGround(world, { size: 20, coarseStep: 2.5, detail: 1 });
        const { material: live } = ground.mesh;
        const version = live.version;
        ground.setDetail(1);
        expect(live.version).toBe(version);
        ground.setDetail(2);
        expect([live.defines!['CAMP_GROUND_DETAIL'], live.version]).toEqual([2, version + 1]);
        ground.dispose();
    });
});
