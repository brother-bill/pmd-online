import * as THREE from 'three';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import {
    SKY_GRADIENT_GLSL, WATER_NORMAL_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL,
} from '../../shared/lib/three/water-shaders';
import type { CampLook } from './camp-3d-look';
import type { CampWorld } from './camp-world';

/**
 * The camp's pond (ticket #3338): the Lakeside's water
 * (`shared/lib/three/water-shaders.ts`: its waves, ripples and sky
 * reflection), coloured the slice's way: shallow to deep by the depth over
 * the pond's bowl, read from a baked height texture of the ground, with
 * foam where it is shallow and a sun glint. One plane, one draw; the only
 * transparent thing in the camp, and the only one that needs to be.
 */

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec3 vWorld;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${WATER_WAVES_GLSL}
${SKY_GRADIENT_GLSL}
${WATER_RIPPLES_GLSL}
${WATER_NORMAL_GLSL}
uniform sampler2D uHeight;
uniform vec4 uRect;
uniform vec2 uHeightRange;
uniform float uWaterY;
uniform float uFullDepth;
uniform float uFoamDepth;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
varying vec3 vWorld;
void main() {
    vec2 uv = (vWorld.xz - uRect.xy) / uRect.zw;
    float ground = uHeightRange.x + texture2D(uHeight, uv).r * uHeightRange.y;
    float depth = uWaterY - ground;
    if (depth < 0.0) discard;
    float dist = length(cameraPosition - vWorld);
    vec3 n = waterNormal(vWorld, dist);
    vec3 v = normalize(cameraPosition - vWorld);
    vec3 col = mix(uShallow, uDeep, smoothstep(0.0, uFullDepth, depth));
    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    vec3 r = reflect(-v, n);
    r.y = abs(r.y);
    col = mix(col, skyGradient(r), fres * 0.45);
    col += uLightColor * pow(max(dot(reflect(-uLightDir, n), v), 0.0), 120.0) * 0.35;
    float wobble = (vnoise(vWorld.xz * 2.5 + uTime * 0.3) - 0.5) * 0.03;
    float foam = 1.0 - smoothstep(0.015, uFoamDepth + wobble, depth);
    col = mix(col, uFoam, foam * 0.85);
    float alpha = max(mix(0.6, 0.92, smoothstep(0.0, 0.35, depth)), foam);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
}
`;

/** The pond's rectangle: its ellipse's box grown 1.6 times, so the bowl's rim is inside it. */
export function pondRect(world: Pick<CampWorld, 'pond'>): { readonly x: number; readonly z: number; readonly w: number; readonly h: number } {
    const { pond } = world;
    return { x: pond.x - pond.rx * 1.6, z: pond.z - pond.rz * 1.6, w: pond.rx * 3.2, h: pond.rz * 3.2 };
}

/** The ground under the pond's rectangle, one byte a texel over its height range. */
export function bakePondHeights(world: Pick<CampWorld, 'pond' | 'heightAt'>, texels: number): { data: Uint8Array; min: number; range: number } {
    const rect = pondRect(world);
    const heights = new Float32Array(texels * texels);
    let min = Infinity;
    let max = -Infinity;
    for (let j = 0; j < texels; j++) {
        for (let i = 0; i < texels; i++) {
            const h = world.heightAt(rect.x + ((i + 0.5) / texels) * rect.w, rect.z + ((j + 0.5) / texels) * rect.h);
            heights[j * texels + i] = h;
            min = Math.min(min, h);
            max = Math.max(max, h);
        }
    }
    const range = Math.max(max - min, 1e-3);
    const data = new Uint8Array(texels * texels);
    for (let k = 0; k < data.length; k++) data[k] = Math.round(((heights[k] - min) / range) * 255);
    return { data, min, range };
}

export class CampPond {
    readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    private readonly heights: THREE.DataTexture;
    private readonly uniforms: Record<string, THREE.IUniform>;

    constructor(world: CampWorld) {
        const { water } = CAMP_3D;
        const rect = pondRect(world);
        const baked = bakePondHeights(world, water.heightTexels);
        this.heights = new THREE.DataTexture(baked.data, water.heightTexels, water.heightTexels, THREE.RedFormat, THREE.UnsignedByteType);
        this.heights.magFilter = THREE.LinearFilter;
        this.heights.minFilter = THREE.LinearFilter;
        this.heights.needsUpdate = true;
        this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
            uTime: { value: 0 },
            uWaveAmp: { value: water.waveAmp },
            uRipple: { value: water.ripple },
            uZenith: { value: new THREE.Color() },
            uHorizon: { value: new THREE.Color() },
            uFogColor: { value: new THREE.Color() },
            uLightDir: { value: new THREE.Vector3(0, 1, 0) },
            uLightColor: { value: new THREE.Color() },
            uDiscSize: { value: 0 },
            uGlow: { value: 0 },
            uHeight: { value: null },
            uRect: { value: new THREE.Vector4(rect.x, rect.z, rect.w, rect.h) },
            uHeightRange: { value: new THREE.Vector2(baked.min, baked.range) },
            uWaterY: { value: world.waterY },
            uFullDepth: { value: water.fullDepth },
            uFoamDepth: { value: water.foamDepth },
            uShallow: { value: new THREE.Color(water.shallow) },
            uDeep: { value: new THREE.Color(water.deep) },
            uFoam: { value: new THREE.Color(water.foam) },
        }]);
        // `merge` clones values; the texture is shared, not copied.
        this.uniforms['uHeight'].value = this.heights;
        const material = new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            transparent: true,
            depthWrite: false,
            fog: true,
        });
        const plane = new THREE.PlaneGeometry(rect.w, rect.h);
        plane.rotateX(-Math.PI / 2);
        this.mesh = new THREE.Mesh(plane, material);
        this.mesh.name = 'camp-3d-pond';
        this.mesh.position.set(rect.x + rect.w / 2, world.waterY, rect.z + rect.h / 2);
        this.mesh.renderOrder = 2;
        // A camp with no pond in its biome draws no water (its bowl is not dug either).
        this.mesh.visible = world.hasPond;
    }

    /** The water's light and sky follow the time of day. */
    setLook(look: CampLook): void {
        const { water } = CAMP_3D;
        const t = look.row;
        const u = this.uniforms;
        (u['uLightDir'].value as THREE.Vector3).copy(look.sunDir);
        (u['uLightColor'].value as THREE.Color).set(t.sun).multiplyScalar(t.sunIntensity / 3);
        (u['uZenith'].value as THREE.Color).set(t.zenith);
        (u['uHorizon'].value as THREE.Color).set(t.horizon);
        (u['uFogColor'].value as THREE.Color).set(t.horizon);
        (u['uShallow'].value as THREE.Color).set(look.night ? water.nightShallow : water.shallow);
        (u['uDeep'].value as THREE.Color).set(look.night ? water.nightDeep : water.deep);
        (u['uFoam'].value as THREE.Color).set(look.night ? water.nightFoam : water.foam);
    }

    setTime(seconds: number): void {
        this.uniforms['uTime'].value = seconds;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.heights.dispose();
    }
}
