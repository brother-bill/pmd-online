import * as THREE from 'three';

import type { CampBiomeWater } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_WATER } from '../../config/camp-3d-water.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { WATER_NORMAL_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL } from '../../../../shared/lib/three/water-shaders';
import type { CampLook } from './camp-3d-look';
import { CAMP_SKY_GLSL, campSkyUniforms } from './camp-3d-sky-glsl';
import type { CampWaterBody, CampWorld } from './camp-world';
import { stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';

/**
 * The camp's water (ticket #3338): the Lakeside's waves
 * (`shared/lib/three/water-shaders.ts`), coloured the slice's way: shallow
 * to deep by the depth over the ground, read from a baked height texture
 * of it. One plane, one draw, per body of water (`CampWorld.waters`): the
 * west pond, or a pool inside the camp (doc 67 §14: the Spring's; the
 * Canyon's river is four), whose shore is wherever the authored ground
 * rises above its level. The surface discards every fragment over dry
 * ground, so a water edge always meets the ground on the heightmap's own
 * contour. With a light column over it the water glows round the column's
 * foot (`setGlow`). The only transparent thing in the camp, and the only
 * one that needs to be.
 *
 * At camp scale (owner 2026-11-24, `CAMP_3D_WATER`): two scrolling detail
 * layers for the normal, a pool's own current along its axis, faded with
 * distance (Medium and up, a define `applyGraphics` switches; Low and the
 * software row keep the shared normal); the camp's own sky in the
 * reflection (`camp-3d-sky-glsl.ts`, the dome's one copy); a sun path,
 * warm at golden hour and the moon's cool one by night; and a soft shore:
 * the surface fades in, the bed reads wet just past the waterline, and the
 * foam is a broken line (the biome's colour: the Spring's teal, never
 * white). The shore's depths and colours are `CAMP_3D.water`'s and the
 * biome's (the shared chunks, and so the lake, are untouched).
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

const f = (n: number): string => n.toFixed(3);
const v2 = ([x, y]: readonly [number, number]): string => `vec2(${f(x)}, ${f(y)})`;
const { caustics, detail, flecks, rings, sunPath, reflect, shore } = CAMP_3D_WATER;
/** The most falls one body of water answers. */
const FEET = 4;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${WATER_WAVES_GLSL}
${WATER_RIPPLES_GLSL}
${WATER_NORMAL_GLSL}
${CAMP_SKY_GLSL}
uniform vec3 uLightColor;
uniform vec2 uFlow;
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
#ifdef CAMP_WATER_DETAIL
const mat2 TURN = mat2(0.8, -0.6, 0.6, 0.8);
vec2 detailGrad(vec2 p) {
    vec2 a = (p - uTime * (uFlow + ${v2(detail.drift[0])})) * ${f(detail.scales[0])};
    vec2 b = TURN * (p - uTime * (uFlow * ${f(detail.flowShare)} + ${v2(detail.drift[1])})) * ${f(detail.scales[1])};
    float na = vnoise(a);
    float nb = vnoise(b);
    vec2 ga = vec2(vnoise(a + vec2(0.1, 0.0)) - na, vnoise(a + vec2(0.0, 0.1)) - na);
    vec2 gb = vec2(vnoise(b + vec2(0.1, 0.0)) - nb, vnoise(b + vec2(0.0, 0.1)) - nb) * TURN;
    return ga * ${f(detail.strengths[0] * 10)} + gb * ${f(detail.strengths[1] * 10)};
}
uniform vec3 uFeet[${FEET}];
/** Light bent by the surface onto the bed: a bright net that keeps folding. */
float caustic(vec2 at) {
    vec2 p = at * ${f(caustics.scale * 6.2832)};
    vec2 i = p;
    float t = uTime * ${f(caustics.speed)};
    for (int n = 1; n < 4; n++) {
        float s = t * (1.0 - 1.4 / float(n));
        i = p + vec2(cos(s - i.x) + sin(s + i.y), sin(s - i.y) + cos(s + i.x));
    }
    return pow(abs(sin(i.x) * cos(i.y)), 6.0) + pow(abs(sin(i.x * 0.7 + i.y * 0.7)), 14.0);
}
#endif
void main() {
    vec2 uv = (vWorld.xz - uRect.xy) / uRect.zw;
    float ground = uHeightRange.x + texture2D(uHeight, uv).r * uHeightRange.y;
    float depth = uWaterY - ground;
    if (depth < 0.0) discard;
    float dist = length(cameraPosition - vWorld);
#ifdef CAMP_WATER_DETAIL
    vec2 g = waves(vWorld.xz).yz + detailGrad(vWorld.xz) * (1.0 - smoothstep(${f(detail.fade.from)}, ${f(detail.fade.to)}, dist));
    float crest = 0.0;
    float froth = 0.0;
    for (int i = 0; i < ${FEET}; i++) {
        if (uFeet[i].z <= 0.0) continue;
        vec2 away = vWorld.xz - uFeet[i].xy;
        float d = length(away);
        float wobble = vnoise(vWorld.xz * 1.3 + float(i) * 7.0) * 1.6;
        float phase = d * ${f(rings.density)} - uTime * ${f(rings.speed)} + wobble;
        float power = exp(-d * ${f(rings.fade)});
        g += away / max(d, 0.05) * cos(phase) * power * ${f(rings.steep)};
        crest = max(crest, smoothstep(0.78, 1.0, sin(phase)) * power * smoothstep(0.25, 0.75, vnoise(vWorld.xz * 2.4 - uTime * 0.2)));
        vec2 run = vec2(atan(away.x, away.y) * 2.2, d - uTime * ${f(flecks.speed)}) * ${f(flecks.scale)};
        float fleck = smoothstep(${f(flecks.share)}, ${f(flecks.share + 0.1)}, vnoise(run) * 0.62 + vnoise(run * 2.3 + 5.0) * 0.38);
        froth = max(froth, fleck * (1.0 - smoothstep(0.3, ${f(flecks.reach)}, d)));
    }
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
#else
    vec3 n = waterNormal(vWorld, dist);
#endif
    vec3 v = normalize(cameraPosition - vWorld);
    vec3 col = mix(uShallow, uDeep, smoothstep(0.0, uFullDepth, depth));
    col = mix(col, uShore, (1.0 - smoothstep(0.0, uShoreDepth, depth)) * uShoreTint);
    col *= mix(1.0, uDeepShade, smoothstep(uFullDepth, uFullDepth * 2.0, depth));
#ifdef CAMP_WATER_DETAIL
    col += (uShallow + 0.12) * caustic(vWorld.xz + g * 0.35) * ${f(caustics.strength)} * (1.0 - smoothstep(0.05, ${f(caustics.depth)}, depth)) * (0.25 + 0.75 * clamp(uLightColor.g, 0.0, 1.0));
#endif
    vec3 r = reflect(-v, n);
    r.y = abs(r.y);
    float fres = ${f(reflect.base)} + ${f(1 - reflect.base)} * pow(clamp(1.0 - dot(n, v), 0.0, 1.0), 3.0);
    col = mix(col, campSky(r), fres * ${f(reflect.strength)});
    vec3 sq = vec3(1.0, ${f(sunPath.squash)}, 1.0);
    float sp = max(dot(normalize(r * sq), normalize(uSunDir * sq)), 0.0);
    float sun = pow(sp, ${f(sunPath.power)}) * ${f(sunPath.broad)};
#ifdef CAMP_WATER_DETAIL
    sun += pow(sp, ${f(sunPath.sharpPower)}) * ${f(sunPath.sharp)};
#endif
    col += uLightColor * sun;
    float lapN = vnoise(vWorld.xz * 5.0 + vec2(uTime * 0.21, -uTime * 0.17));
    float foam = (1.0 - smoothstep(0.0, ${f(shore.foamWidth)}, abs(depth - uFoamDepth + (lapN - 0.5) * 0.03))) * (0.6 + 0.4 * lapN);
    float lap = smoothstep(0.55, 0.9, sin(depth / uLapDepth * 9.0 + uTime * 1.4 + lapN * 3.0) * 0.5 + 0.5);
    lap *= (1.0 - smoothstep(uFoamDepth, uLapDepth, depth)) * smoothstep(0.3, 0.7, lapN);
    foam = max(foam, lap * 0.6);
#ifdef CAMP_WATER_DETAIL
    foam = max(foam, max(crest * ${f(rings.foam)}, froth * ${f(flecks.alpha)}));
#endif
    col = mix(col, uFoam, foam * 0.85);
    float glow = uGlowAt.w > 0.0 ? 1.0 - smoothstep(0.0, uGlowAt.w, length(vWorld.xz - uGlowAt.xy)) : 0.0;
    col += uGlowColor * glow * glow * (0.85 + 0.15 * sin(uTime * 1.3));
    float edge = smoothstep(0.0, uSoftEdge, depth);
    float wet = smoothstep(0.0, ${f(shore.wetDepth * 0.3)}, depth) * (1.0 - smoothstep(${f(shore.wetDepth * 0.3)}, ${f(shore.wetDepth)}, depth)) * ${f(shore.wet)};
    float water = max(max(mix(0.6, 0.92, smoothstep(0.0, 0.35, depth)) * edge, foam * 0.9), glow * 0.95);
    float alpha = water + wet * (1.0 - water);
    col *= water / max(alpha, 1e-3);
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

/** `out` = the sRGB mix of two hex colours, `t` of the way to `b` (the look's own rule); the falls mix theirs the same way. */
export function mixWaterColour(out: THREE.Color, a: number, b: number, t: number): THREE.Color {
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
        const feet = Array.from({ length: FEET }, (_, i) => {
            const at = body.feet?.[i];
            return at ? new THREE.Vector3(at.x, at.z, 1) : new THREE.Vector3();
        });
        const baked = bakePondHeights(world, water.heightTexels, rect);
        this.heights = new THREE.DataTexture(baked.data, water.heightTexels, water.heightTexels, THREE.RedFormat, THREE.UnsignedByteType);
        this.heights.magFilter = THREE.LinearFilter;
        this.heights.minFilter = THREE.LinearFilter;
        this.heights.needsUpdate = true;
        const flow = CAMP_3D_WATER.flows[body.id] ?? [0, 0];
        this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, campSkyUniforms(), {
            uTime: { value: 0 },
            uWaveAmp: { value: water.waveAmp },
            uRipple: { value: water.ripple },
            uLightColor: { value: new THREE.Color() },
            uFeet: { value: feet },
            uFlow: { value: new THREE.Vector2(flow[0], flow[1]) },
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
            uSoftEdge: { value: CAMP_3D_WATER.shore.softEdge },
            uDeepShade: { value: water.deepShade },
            uLapDepth: { value: water.lapDepth },
            uGlowAt: { value: new THREE.Vector4(0, 0, 0, 0) },
            uGlowColor: { value: new THREE.Color(0, 0, 0) },
        }]);
        // `merge` clones values; the texture is shared, not copied.
        this.uniforms['uHeight'].value = this.heights;
        // The time of day's grade, which its tone mapping chunk applies (stage-grade.ts).
        Object.assign(this.uniforms, stageGradeUniforms());
        const material = new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            defines: { CAMP_WATER_DETAIL: '' },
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

    /**
     * The camp-scale detail from `CAMP_3D_WATER.detail.fromDensity` of
     * ground cover up; below it (Low, the software row) the shared water's
     * normal and no glint, today's cost. A define: a change recompiles the
     * one program. Returns whether it changed.
     */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
        const on = settings.foliageDensity >= CAMP_3D_WATER.detail.fromDensity;
        const material = this.mesh.material;
        if (on === this.detailed) return false;
        if (on) material.defines['CAMP_WATER_DETAIL'] = '';
        else delete material.defines['CAMP_WATER_DETAIL'];
        material.needsUpdate = true;
        return true;
    }

    /** Whether the camp-scale detail is drawn (`applyGraphics`). */
    get detailed(): boolean {
        return 'CAMP_WATER_DETAIL' in this.mesh.material.defines;
    }

    /**
     * The water's light and sky follow the time of day: the look's blend
     * and its own sky (the dome's uniforms, copied), its colours eased to
     * the night's by the night's share.
     */
    setLook(look: CampLook): void {
        const water = this.colours;
        const u = this.uniforms;
        const night = look.nightShare;
        const sky = look.skyUniforms;
        for (const key of ['uZenith', 'uHorizon', 'uGround', 'uGlow', 'uHaze'] as const) (u[key].value as THREE.Color).copy(sky[key].value);
        u['uHazeBand'].value = sky.uHazeBand.value;
        (u['uSunDir'].value as THREE.Vector3).copy(sky.uSunDir.value);
        (u['uLightColor'].value as THREE.Color).copy(look.sun.color).multiplyScalar(look.sun.intensity / 3);
        mixWaterColour(u['uShallow'].value as THREE.Color, water.shallow, water.nightShallow, night);
        mixWaterColour(u['uDeep'].value as THREE.Color, water.deep, water.nightDeep, night);
        mixWaterColour(u['uFoam'].value as THREE.Color, water.foam, water.nightFoam, night);
        mixWaterColour(u['uShore'].value as THREE.Color, this.shore, CAMP_3D.water.nightShore, night);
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
