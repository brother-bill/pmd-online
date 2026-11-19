import * as THREE from 'three';

import type { CampBiomeWater } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import {
    SKY_GRADIENT_GLSL, WATER_NORMAL_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL,
} from '../../../../shared/lib/three/water-shaders';
import type { CampLook } from './camp-3d-look';
import type { CampWaterBody, CampWorld } from './camp-world';

/**
 * The camp's water (ticket #3338): the Lakeside's water
 * (`shared/lib/three/water-shaders.ts`: its waves, ripples and sky
 * reflection), coloured the slice's way: shallow to deep by the depth over
 * the ground, read from a baked height texture of it, with foam where it is
 * shallow and a sun glint. One plane, one draw, per body of water
 * (`CampWorld.waters`): the west pond, or a pool inside the camp (doc 67
 * §14: the Spring's), whose shore is wherever the authored ground rises
 * above its level. The surface discards every fragment over dry ground, so
 * a water edge always meets the ground on the heightmap's own contour. With
 * a light column over it the water glows round the column's foot
 * (`setGlow`). The only transparent thing in the camp, and the only one
 * that needs to be.
 *
 * The shore is the camp's own (`CAMP_3D.water`'s shore rows; the shared
 * chunks, and so the lake, are untouched): the bed (the biome's sand) shows
 * through the shallows, the deep darkens past `fullDepth`, the foam at the
 * waterline is broken by noise and laps shoreward in a band, and the
 * surface fades in over `softEdge` of depth, so the edge is soft against
 * the ground rather than cut at the contour. One noise tap and one sine a
 * fragment more than the plain water, in the same one draw.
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
uniform vec3 uShore;
uniform float uShoreDepth;
uniform float uShoreTint;
uniform float uSoftEdge;
uniform float uDeepShade;
uniform float uLapDepth;
uniform vec4 uGlowAt;
uniform vec3 uGlowColor;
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
    col = mix(col, uShore, (1.0 - smoothstep(0.0, uShoreDepth, depth)) * uShoreTint);
    col *= mix(1.0, uDeepShade, smoothstep(uFullDepth, uFullDepth * 2.0, depth));
    float fres = pow(clamp(1.0 - dot(n, v), 0.0, 1.0), 3.0);
    vec3 r = reflect(-v, n);
    r.y = abs(r.y);
    col = mix(col, skyGradient(r), fres * 0.45);
    col += uLightColor * pow(max(dot(reflect(-uLightDir, n), v), 0.0), 120.0) * 0.35;
    float wobble = (vnoise(vWorld.xz * 2.5 + uTime * 0.3) - 0.5) * 0.03;
    float foam = 1.0 - smoothstep(0.015, uFoamDepth + wobble, depth);
    float lapN = vnoise(vWorld.xz * 5.0 + vec2(uTime * 0.21, -uTime * 0.17));
    float lap = smoothstep(0.55, 0.9, sin(depth / uLapDepth * 9.0 + uTime * 1.4 + lapN * 3.0) * 0.5 + 0.5);
    lap *= (1.0 - smoothstep(uFoamDepth, uLapDepth, depth)) * smoothstep(0.3, 0.7, lapN);
    foam = max(foam * (0.7 + 0.3 * lapN), lap * 0.6);
    col = mix(col, uFoam, foam * 0.85);
    float glow = uGlowAt.w > 0.0 ? 1.0 - smoothstep(0.0, uGlowAt.w, length(vWorld.xz - uGlowAt.xy)) : 0.0;
    col += uGlowColor * glow * glow * (0.85 + 0.15 * sin(uTime * 1.3));
    float alpha = max(max(mix(0.6, 0.92, smoothstep(0.0, 0.35, depth)), foam), glow * 0.95);
    alpha *= smoothstep(0.0, uSoftEdge, depth);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
}
`;

type WaterRect = CampWaterBody['rect'];

/** The pond's rectangle: its ellipse's box grown 1.6 times, so the bowl's rim is inside it. */
export function pondRect(world: Pick<CampWorld, 'pond'>): WaterRect {
    const { pond } = world;
    return { x: pond.x - pond.rx * 1.6, z: pond.z - pond.rz * 1.6, w: pond.rx * 3.2, h: pond.rz * 3.2 };
}

/** The west pond as a body of water, whether or not the biome draws it. */
export function westPondBody(world: Pick<CampWorld, 'pond' | 'waterY'>): CampWaterBody {
    return { id: 'pond', rect: pondRect(world), waterY: world.waterY, inCamp: false };
}

/** The ground under a body's rectangle (the west pond's unless told), one byte a texel over its height range. */
export function bakePondHeights(
    world: Pick<CampWorld, 'pond' | 'heightAt'>,
    texels: number,
    rect: WaterRect = pondRect(world),
): { data: Uint8Array; min: number; range: number } {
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

/** `out` = the sRGB mix of two hex colours, `t` of the way to `b` (the look's own rule). */
function mixInto(out: THREE.Color, a: number, b: number, t: number): THREE.Color {
    const ch = (hex: number, shift: number) => ((hex >> shift) & 255) / 255;
    const mix = (shift: number) => ch(a, shift) + (ch(b, shift) - ch(a, shift)) * t;
    return out.setRGB(mix(16), mix(8), mix(0), THREE.SRGBColorSpace);
}

export class CampPond {
    readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    private readonly heights: THREE.DataTexture;
    private readonly uniforms: Record<string, THREE.IUniform>;

    /**
     * `body`: the water to draw, the west pond unless told (a pool from
     * `world.waters`); `colours`: the biome's water (`CAMP_3D.water`'s
     * unless told); `shore`: the bed seen through the shallows, the biome's
     * sand (the Forest's unless told).
     */
    constructor(
        world: CampWorld,
        readonly body: CampWaterBody = westPondBody(world),
        private readonly colours: CampBiomeWater = CAMP_3D.water,
        private readonly shore: number = CAMP_3D.world.colours.sand,
    ) {
        const { water } = CAMP_3D;
        const { rect } = body;
        const baked = bakePondHeights(world, water.heightTexels, rect);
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
            uWaterY: { value: body.waterY },
            uFullDepth: { value: water.fullDepth },
            uFoamDepth: { value: water.foamDepth },
            uShallow: { value: new THREE.Color(colours.shallow) },
            uDeep: { value: new THREE.Color(colours.deep) },
            uFoam: { value: new THREE.Color(colours.foam) },
            uShore: { value: new THREE.Color(shore) },
            uShoreDepth: { value: water.shoreDepth },
            uShoreTint: { value: water.shoreTint },
            uSoftEdge: { value: water.softEdge },
            uDeepShade: { value: water.deepShade },
            uLapDepth: { value: water.lapDepth },
            uGlowAt: { value: new THREE.Vector4(0, 0, 0, 0) },
            uGlowColor: { value: new THREE.Color(0, 0, 0) },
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
        this.mesh.name = body.inCamp ? `camp-3d-pool:${body.id}` : 'camp-3d-pond';
        this.mesh.position.set(rect.x + rect.w / 2, body.waterY, rect.z + rect.h / 2);
        this.mesh.renderOrder = 2;
        // A camp with no pond in its biome draws no west pond (its bowl is not dug either); a pool always draws.
        this.mesh.visible = body.inCamp || world.hasPond;
    }

    /**
     * A light column's foot on the water: a glow of `colour` × `strength`
     * fading out over `radius` world units round (`x`, `z`). Strength 0 or
     * no radius is none (the default).
     */
    setGlow(x: number, z: number, radius: number, colour: number, strength: number): void {
        (this.uniforms['uGlowAt'].value as THREE.Vector4).set(x, z, strength > 0 ? radius : 0, 0);
        (this.uniforms['uGlowColor'].value as THREE.Color).set(colour).multiplyScalar(strength);
    }

    /** The water's light and sky follow the time of day: the look's blend, its colours eased to the night's by the night's share. */
    setLook(look: CampLook): void {
        const water = this.colours;
        const u = this.uniforms;
        const night = look.nightShare;
        (u['uLightDir'].value as THREE.Vector3).copy(look.sunDir);
        (u['uLightColor'].value as THREE.Color).copy(look.sun.color).multiplyScalar(look.sun.intensity / 3);
        (u['uZenith'].value as THREE.Color).copy(look.zenith);
        (u['uHorizon'].value as THREE.Color).copy(look.horizon);
        (u['uFogColor'].value as THREE.Color).copy(look.horizon);
        mixInto(u['uShallow'].value as THREE.Color, water.shallow, water.nightShallow, night);
        mixInto(u['uDeep'].value as THREE.Color, water.deep, water.nightDeep, night);
        mixInto(u['uFoam'].value as THREE.Color, water.foam, water.nightFoam, night);
        mixInto(u['uShore'].value as THREE.Color, this.shore, CAMP_3D.water.nightShore, night);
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
