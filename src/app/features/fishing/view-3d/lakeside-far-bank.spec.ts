import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { orbitPosition } from '../../../shared/lib/three/orbit-placement';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import { WATER_FRAGMENT } from './lakeside-shaders';
import { arcPoint, farBankArc, radialFog } from './lakeside-scene';

/**
 * The far shore's haze is the same across the frame (owner, 2026-11-20: "a
 * faint transparent rectangle over the left half of the screen"). Every
 * camera stop leans left of straight out, so a straight shore met the
 * frame's left half nearly twice as far off as its right, and the fog took
 * that half to the horizon's near-white. The bank stands on an arc round
 * the leader now, fogged by straight-line distance as the water is.
 */

const [cx, , cz] = F.leaderAnchor;
const pivot = new THREE.Vector3(cx, F.leaderAnchor[1] + F.cameraAim.pivotRise, cz);

/** Where a ray from the camera at `heading` (radians off -z, +x right) meets the far shore. */
function shoreHit(cam: THREE.Vector3, heading: number): { readonly distance: number; readonly angle: number } {
    const dx = Math.sin(heading);
    const dz = -Math.cos(heading);
    const ox = cam.x - cx;
    const oz = cam.z - cz;
    const b = ox * dx + oz * dz;
    const c = ox * ox + oz * oz - F.art.farShoreRadius ** 2;
    const t = -b + Math.sqrt(b * b - c);
    const x = ox + t * dx;
    const z = oz + t * dz;
    return { distance: t, angle: Math.atan2(x, -z) };
}

/** The camera at a stop and distance, and the heading it looks along (`LakesideScene.placeCamera`). */
function cameraAt(az: number, dist: number): { readonly cam: THREE.Vector3; readonly heading: number } {
    const cam = orbitPosition({ az, polar: F.camera.pitch, dist }, pivot, new THREE.Vector3());
    return { cam, heading: Math.atan2(pivot.x - cam.x, -(pivot.z - cam.z)) };
}

/** Half the frame's horizontal field of view at `aspect` (width / height). */
function halfFov(aspect: number): number {
    return Math.atan(Math.tan(THREE.MathUtils.degToRad(F.cameraFovDeg) / 2) * aspect);
}

describe('Lakeside far bank', () => {
    it('stands every point of its shore one distance off the leader', () => {
        const at = new THREE.Vector3();
        for (let i = 0; i <= 20; i++) {
            const angle = farBankArc(i / 20, F.art.farBankHalfArc);
            arcPoint(angle, F.art.farShoreRadius, at);
            expect(Math.hypot(at.x - cx, at.z - cz)).toBeCloseTo(F.art.farShoreRadius, 6);
        }
        expect(farBankArc(0, 1.2)).toBe(-1.2);
        expect(farBankArc(1, 1.2)).toBe(1.2);
        // Straight out is -z: the arc's middle is the old straight shore's.
        arcPoint(0, F.art.farShoreRadius, at);
        expect(at.x).toBeCloseTo(cx, 6);
        expect(at.z).toBeCloseTo(cz - F.art.farShoreRadius, 6);
    });

    it('meets both edges of a 16:9 frame at the same distance, at every stop', () => {
        const half = halfFov(16 / 9);
        for (const az of F.camera.stops) {
            for (const dist of [F.camera.minDistance, F.camera.startDistance, F.camera.maxDistance]) {
                const { cam, heading } = cameraAt(az, dist);
                const left = shoreHit(cam, heading - half).distance;
                const right = shoreHit(cam, heading + half).distance;
                // The straight shore at z -104 was 190 off on the left and 113 on the right at the start stop.
                expect(Math.abs(left - right) / Math.min(left, right)).toBeLessThan(0.12);
            }
        }
    });

    it('reaches past the edge of the widest frame (32:9) at every stop', () => {
        const half = halfFov(32 / 9);
        for (const az of F.camera.stops) {
            for (const dist of [F.camera.minDistance, F.camera.maxDistance]) {
                const { cam, heading } = cameraAt(az, dist);
                for (const edge of [heading - half, heading + half]) {
                    expect(Math.abs(shoreHit(cam, edge).angle)).toBeLessThan(F.art.farBankHalfArc);
                }
            }
        }
    });

    it('is fogged by straight-line distance, as the water is', () => {
        const material = new THREE.MeshLambertMaterial();
        radialFog(material);
        const shader = { vertexShader: 'void main() {\n#include <fog_vertex>\n}', fragmentShader: '', uniforms: {} };
        material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
        expect(shader.vertexShader).not.toContain('#include <fog_vertex>');
        expect(shader.vertexShader).toContain('vFogDepth = length( mvPosition.xyz );');
        expect(material.customProgramCacheKey()).toBe('lake-radial-fog');
    });
});

describe('Lakeside water glint', () => {
    it('is weighted by Fresnel down to a floor, and capped below a white sheet', () => {
        const w = F.water;
        expect(w.specularFresnelFloor).toBeGreaterThan(0);
        expect(w.specularFresnelFloor).toBeLessThan(0.25);
        expect(w.specularMax).toBeGreaterThan(0.5);
        expect(w.specularMax).toBeLessThan(1);
        expect(WATER_FRAGMENT).toContain('glint *= mix(uSpecularFloor, 1.0, smoothstep(0.1, 0.6, fres));');
        expect(WATER_FRAGMENT).toContain('col += uLightColor * min(glint, uSpecularMax);');
        // The unweighted, uncapped term is gone.
        expect(WATER_FRAGMENT).not.toMatch(/col \+= uLightColor \* pow\(/);
    });
});
