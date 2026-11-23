import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { clearOfKeepOut } from './camp-3d-foliage';
import { campGrassShown, grassGround, type CampLawn } from './camp-3d-grass';
import { CAMP_GROUND_NOISE_GLSL } from './camp-3d-ground';
import type { FoliageUniforms } from './camp-3d-materials';
import { fbm, smoothstep } from './camp-noise';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The blade lawn (owner 2026-11-23: "I simply don't like the way it looks
 * at all", pointing at spacejack/terra): single thin blades in place of the
 * tufts, `CAMP_3D.blades`. The idea is terra's (one blade instanced many
 * times, built in the vertex shader from per-blade numbers, shaded from a
 * dark root to a lit tip over the ground's own colour); the code is ours.
 *
 * - **One draw.** A `Mesh` on an `InstancedBufferGeometry`: the base is one
 *   strip (`bladeStrip`: x across the blade, -1..1, and y up it, 0..1,
 *   rows of two and a pointed tip), and each blade is four attributes:
 *   `aRoot` (its root, world, and its turn), `aShape` (width, height, lean
 *   and curve, a byte each), `aColour` and `aGround` (the blade's colour
 *   and the ground's under it, sRGB bytes, with the ground's normal's x
 *   and z in their fourth).
 * - **Where and which.** `scatterCampBlades`: seeded from the camp, never
 *   the gameplay RNG, on grass ground clear of every keep-out (the tufts'
 *   rules, `grassGround`, `campCoverKeepOut`), denser in meadows, full on
 *   the camp and round it, thinning out where the camera never looks.
 *   The ground's colour, normal and edge are read off a grid
 *   (`sampleBladeGround`) rather than per blade: a blade near a path, the
 *   pond or a keep-out grows shorter, so the lawn thins into it.
 * - **When.** As the tufts (`campGrassShown`): a setting draws the first
 *   `foliageDensity` share of the scatter from `grass.fromDensity` up, and
 *   none below it (Low and the software row).
 * - **Shader.** Three's Lambert with `onBeforeCompile` (`patchBladeShader`),
 *   so the sun and the sky's light by time of day, the fog and the sun's
 *   shadow map stay three's own. Blade normals lean to the ground's, so a
 *   blade is lit as the ground beside it is. The wind is value noise
 *   scrolling across the field, times `uWind` (Reduce Motion's 0 holds it).
 *
 * It casts no shadow and is kept from the AO pass, as the tufts were.
 */

/** The scatter as the draw's attribute arrays: four numbers a blade each. */
export interface CampBladeField {
    readonly count: number;
    /** x, y, z of the root (world) and the blade's turn about up, radians. */
    readonly root: Float32Array;
    /** Width, height, lean and curve, each a byte of its `CAMP_3D.blades` range. */
    readonly shape: Uint8Array;
    /** The blade's colour (sRGB bytes) and the ground normal's x. */
    readonly colour: Uint8Array;
    /** The ground's colour under it (sRGB bytes) and the ground normal's z. */
    readonly ground: Uint8Array;
}

/** The tallest blade: the shape byte's 255 is this high. */
export const BLADE_MAX_HEIGHT = (CAMP_3D.blades.height.min + CAMP_3D.blades.height.spread) * (1 + CAMP_3D.blades.meadowHeight);

/** Triangles a blade: a quad a row and the tip. */
export const BLADE_TRIANGLES = 2 * CAMP_3D.blades.segs - 1;

/** The ground under the scatter, every `step` units: grass or not (blurred to an edge), its colour, its normal. */
interface BladeGround {
    readonly x0: number;
    readonly z0: number;
    readonly n: number;
    readonly step: number;
    /** 1 where the blades may grow, box-blurred over `CAMP_3D.blades.edge`. */
    readonly edge: Float32Array;
    /** Linear rgb a node. */
    readonly colour: Float32Array;
    /** The ground normal's x and z a node. */
    readonly normal: Float32Array;
}

/** The grid the blades read their ground from, world units a cell. */
const GROUND_STEP = 0.25;

function sampleBladeGround(world: CampWorld, keepOut: readonly WorldRect[]): BladeGround {
    const { reach } = CAMP_3D.grass;
    const step = GROUND_STEP;
    const x0 = world.centre.x - reach - step;
    const z0 = world.centre.z - reach - step;
    const n = Math.ceil((2 * reach) / step) + 3;
    const height = new Float32Array(n * n);
    const open = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            const x = x0 + i * step;
            const z = z0 + j * step;
            height[j * n + i] = world.heightAt(x, z);
            open[j * n + i] = grassGround(world, x, z) && clearOfKeepOut(keepOut, x, z) ? 1 : 0;
        }
    }
    const normal = new Float32Array(n * n * 2);
    const colour = new Float32Array(n * n * 3);
    const c = new THREE.Color();
    const at = (i: number, j: number) => height[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            const k = j * n + i;
            const nx = (at(i - 1, j) - at(i + 1, j)) / (2 * step);
            const nz = (at(i, j - 1) - at(i, j + 1)) / (2 * step);
            const len = Math.hypot(nx, 1, nz);
            normal[k * 2] = nx / len;
            normal[k * 2 + 1] = nz / len;
            world.groundColour(x0 + i * step, z0 + j * step, 1 - 1 / len, c);
            colour[k * 3] = c.r;
            colour[k * 3 + 1] = c.g;
            colour[k * 3 + 2] = c.b;
        }
    }
    return { x0, z0, n, step, edge: boxBlur(open, n, Math.max(1, Math.round(CAMP_3D.blades.edge / step))), colour, normal };
}

/** A box blur of radius `r` cells, both ways (edges clamped). */
function boxBlur(field: Float32Array, n: number, r: number): Float32Array {
    const pass = (src: Float32Array, dx: number, dy: number): Float32Array => {
        const out = new Float32Array(n * n);
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                let sum = 0;
                for (let d = -r; d <= r; d++) {
                    const ii = Math.min(n - 1, Math.max(0, i + d * dx));
                    const jj = Math.min(n - 1, Math.max(0, j + d * dy));
                    sum += src[jj * n + ii];
                }
                out[j * n + i] = sum / (2 * r + 1);
            }
        }
        return out;
    };
    return pass(pass(field, 1, 0), 0, 1);
}

/** Bilinear read of `width` numbers a node at (x, z), into `out`. */
function sampleAt(ground: BladeGround, field: Float32Array, width: number, x: number, z: number, out: number[]): void {
    const { n, step } = ground;
    const fx = Math.min(n - 1.001, Math.max(0, (x - ground.x0) / step));
    const fz = Math.min(n - 1.001, Math.max(0, (z - ground.z0) / step));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const a = (j * n + i) * width;
    const b = a + width;
    const c = a + n * width;
    const d = c + width;
    for (let k = 0; k < width; k++) {
        out[k] = (field[a + k] * (1 - u) + field[b + k] * u) * (1 - v) + (field[c + k] * (1 - u) + field[d + k] * u) * v;
    }
}

const byte = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 255);

/**
 * The whole scatter, at full density: up to `max` blades within
 * `CAMP_3D.grass.reach` of the camp's centre, in the order a setting draws
 * them (its first share is a thinner lawn, not a different one).
 */
export function scatterCampBlades(world: CampWorld, seed: string, max: number, keepOut: readonly WorldRect[] = []): CampBladeField {
    const config = CAMP_3D.blades;
    const { reach } = CAMP_3D.grass;
    const rng = mulberry32(hashString(`camp-3d-blades:${seed}`));
    const root = new Float32Array(max * 4);
    const shape = new Uint8Array(max * 4);
    const colour = new Uint8Array(max * 4);
    const ground = new Uint8Array(max * 4);
    if (max === 0) return { count: 0, root, shape, colour, ground };
    const field = sampleBladeGround(world, keepOut);
    const { centre } = world;
    const { meadow, falloff, jitter, height } = config;
    const edge = [0];
    const rgb = [0, 0, 0];
    const nxz = [0, 0];
    const blade = new THREE.Color();
    const srgb = new THREE.Color();
    let count = 0;
    for (let i = 0; i < max * 12 && count < max; i++) {
        const a = rng() * Math.PI * 2;
        const rr = Math.sqrt(rng()) * reach;
        const x = centre.x + Math.cos(a) * rr;
        const z = centre.z + Math.sin(a) * rr;
        const keep = 1 - (1 - falloff.floor) * smoothstep(falloff.from, falloff.to, world.campDistance(x, z));
        const lush = smoothstep(-0.3, 0.3, fbm((x - centre.x) * meadow.scale + 7, (z - centre.z) * meadow.scale, 2));
        if (rng() >= keep * (meadow.floor + (1 - meadow.floor) * lush)) continue;
        sampleAt(field, field.edge, 1, x, z, edge);
        if (edge[0] <= 0 || !grassGround(world, x, z) || !clearOfKeepOut(keepOut, x, z)) continue;
        const k = count * 4;
        root[k] = x;
        root[k + 1] = world.heightAt(x, z) - 0.015;
        root[k + 2] = z;
        root[k + 3] = rng() * Math.PI * 2;
        const tall = (height.min + height.spread * rng()) * (1 + config.meadowHeight * lush) * (0.15 + 0.85 * smoothstep(0.3, 0.95, edge[0]));
        shape[k] = byte(rng());
        shape[k + 1] = byte(tall / BLADE_MAX_HEIGHT);
        shape[k + 2] = byte(rng());
        shape[k + 3] = byte(rng());
        sampleAt(field, field.colour, 3, x, z, rgb);
        sampleAt(field, field.normal, 2, x, z, nxz);
        blade.setRGB(rgb[0], rgb[1], rgb[2]).offsetHSL(jitter.hue * (rng() - 0.5), 0, 0).multiplyScalar(1 + jitter.light * (rng() - 0.5));
        blade.getRGB(srgb, THREE.SRGBColorSpace);
        colour[k] = byte(srgb.r);
        colour[k + 1] = byte(srgb.g);
        colour[k + 2] = byte(srgb.b);
        colour[k + 3] = byte(nxz[0] * 0.5 + 0.5);
        srgb.setRGB(rgb[0], rgb[1], rgb[2]).getRGB(srgb, THREE.SRGBColorSpace);
        ground[k] = byte(srgb.r);
        ground[k + 1] = byte(srgb.g);
        ground[k + 2] = byte(srgb.b);
        ground[k + 3] = byte(nxz[1] * 0.5 + 0.5);
        count++;
    }
    return { count, root, shape, colour, ground };
}

/** One blade's strip: x across (-1..1, 0 at the tip), y up it (0..1); a quad a row and a pointed tip. */
export function bladeStrip(segs: number = CAMP_3D.blades.segs): { readonly position: Float32Array; readonly index: Uint16Array } {
    const position = new Float32Array((segs * 2 + 1) * 3);
    for (let r = 0; r < segs; r++) {
        position.set([-1, r / segs, 0, 1, r / segs, 0], r * 6);
    }
    position.set([0, 1, 0], segs * 6);
    const index: number[] = [];
    for (let r = 0; r < segs - 1; r++) {
        const a = r * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    index.push((segs - 1) * 2, (segs - 1) * 2 + 1, segs * 2);
    return { position, index: Uint16Array.from(index) };
}

const f = (n: number) => n.toFixed(4);

// (GLSL notes, kept out of the shipped string:)
// The blade grows from its root along up, bends forward (its face normal)
// by lean·t + curve·t², and the wind pushes its tip down wind by t²; the
// height loses a little of what the bend takes, so a bent blade is not
// longer. Its normal is the ground's at the root, leaning to the face
// turned to the camera up the blade, and rounded across it.
// Past its leader by fade.from..fade.to (along the camera's distance) it
// shrinks to nothing and takes the ground's colour.
function bladeVertex(): { pars: string; body: string } {
    const b = CAMP_3D.blades;
    const w = b.wind;
    const windDir = `vec2(${f(w.dir[0])}, ${f(w.dir[1])})`;
    const windDir3 = `vec3(${f(w.dir[0])}, 0.0, ${f(w.dir[1])})`;
    return {
        pars: /* glsl */ `
attribute vec4 aRoot;
attribute vec4 aShape;
attribute vec4 aColour;
attribute vec4 aGround;
uniform float uTime;
uniform float uWind;
uniform vec3 uFocus;
varying vec3 vBladeColour;
varying vec3 vBladeGround;
varying vec2 vBlade;
varying float vBladeFade;
${CAMP_GROUND_NOISE_GLSL}`,
        body: /* glsl */ `
vec3 bgRoot = aRoot.xyz;
vec3 bgSide = vec3(cos(aRoot.w), 0.0, sin(aRoot.w));
vec3 bgFwd = vec3(-bgSide.z, 0.0, bgSide.x);
vec3 bgEye = cameraPosition - bgRoot;
vBladeFade = smoothstep(${f(b.fade.from)}, ${f(b.fade.to)}, length(bgEye) - distance(uFocus, cameraPosition));
float bgT = position.y;
float bgH = aShape.y * ${f(BLADE_MAX_HEIGHT)} * (1.0 - vBladeFade);
float bgBend = (aShape.z * ${f(b.lean)} + aShape.w * ${f(b.curve)} * bgT) * bgT;
float bgGust = campGroundNoise(bgRoot.xz * ${f(w.scale)} - ${windDir} * (uTime * ${f(w.speed)}));
float bgPush = uWind * (bgGust * bgGust * ${f(w.bend)} + sin(uTime * 2.3 + dot(bgRoot.xz, vec2(4.7, 6.1))) * ${f(w.flutter)}) * bgT * bgT;
vec3 bgAt = bgRoot + bgSide * (position.x * (${f(b.width.min)} + aShape.x * ${f(b.width.spread)}) * pow(1.0 - bgT, 0.6))
    + (bgFwd * bgBend + ${windDir3} * bgPush) * bgH;
bgAt.y += bgH * bgT * (1.0 - 0.4 * (bgBend * bgBend + bgPush * bgPush));
vec3 bgUp = vec3(aColour.w * 2.0 - 1.0, 0.0, aGround.w * 2.0 - 1.0);
bgUp.y = sqrt(max(1.0 - dot(bgUp.xz, bgUp.xz), 0.0));
vec3 objectNormal = normalize(bgUp + (bgFwd * sign(dot(bgFwd, bgEye) + 1e-4) * 0.4 + bgSide * position.x * 0.3) * bgT);
vBlade = position.xy;
vBladeColour = pow(aColour.rgb, vec3(2.2));
vBladeGround = pow(aGround.rgb, vec3(2.2));
`,
    };
}

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vBladeColour;
varying vec3 vBladeGround;
varying vec2 vBlade;
varying float vBladeFade;
`;

// (GLSL notes, kept out of the shipped string:)
// Root to tip: the ground's colour at the root, the blade's own darkened
// and desaturated low on it, lit and warmed at the tip; its edges a little
// darker than its midrib; far away, the ground's colour again.
function bladeColour(): string {
    const b = CAMP_3D.blades;
    return /* glsl */ `
float bgL = dot(vBladeColour, vec3(0.2126, 0.7152, 0.0722));
vec3 bgC = mix(mix(vec3(bgL), vBladeColour, ${f(b.rootSat)}) * ${f(b.rootDark)},
    vBladeColour * vec3(${b.tipWarm.map(f).join(', ')}) * ${f(b.tipLight)}, smoothstep(0.1, 1.0, vBlade.y));
bgC = mix(vBladeGround, bgC, smoothstep(0.0, 0.3, vBlade.y)) * (1.0 - ${f(b.rib)} * vBlade.x * vBlade.x);
diffuseColor.rgb *= mix(bgC, vBladeGround, vBladeFade);
`;
}

/** Both faces lit by the blade's own normal: no back-face flip, which would turn a ground-leaning normal down. */
const NORMAL_BEGIN = /* glsl */ `
float faceDirection = 1.0;
vec3 normal = normalize(vNormal);
vec3 nonPerturbedNormal = normal;
`;

// (GLSL notes, kept out of the shipped string:)
// The sun (or moon) behind a blade lights it through: after three's light
// loop `directLight` is its last directional light, the camp's one, with
// the shadow map already applied, so a blade in a tree's shadow does not glow.
function bladeBackLight(): string {
    return /* glsl */ `
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb
    * (${f(CAMP_3D.blades.back)} * vBlade.y * pow(max(dot(normalize(vViewPosition), -directLight.direction), 0.0), 2.0));
#endif
`;
}

/** The anchors in three's Lambert shaders the patch hangs off, for a spec to hold against a three bump. */
export const BLADE_SHADER_ANCHORS = {
    vertex: ['#include <common>', '#include <beginnormal_vertex>', '#include <begin_vertex>'],
    fragment: ['#include <common>', '#include <color_fragment>', '#include <normal_fragment_begin>', '#include <lights_fragment_end>'],
} as const;

/** Three's Lambert program as the blades' (`onBeforeCompile`'s body, exported for its spec). */
export function patchBladeShader(
    shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> },
    uniforms: Pick<FoliageUniforms, 'uTime' | 'uWind' | 'uFocus'>,
): void {
    Object.assign(shader.uniforms, { uTime: uniforms.uTime, uWind: uniforms.uWind, uFocus: uniforms.uFocus });
    const vertex = bladeVertex();
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${vertex.pars}`)
        .replace('#include <beginnormal_vertex>', vertex.body)
        .replace('#include <begin_vertex>', 'vec3 transformed = bgAt;');
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
        .replace('#include <color_fragment>', bladeColour())
        .replace('#include <normal_fragment_begin>', NORMAL_BEGIN)
        .replace('#include <lights_fragment_end>', bladeBackLight());
}

/** The blades' material: Lambert, both faces, patched. */
export function bladeGrassMaterial(uniforms: FoliageUniforms): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = shader => patchBladeShader(shader, uniforms);
    material.customProgramCacheKey = () => 'camp-blades';
    return material;
}

export interface CampBladeGrassOptions {
    /** What the scatter is seeded from: the camp (its terrain id). */
    readonly seed: string;
    /** Multiplies `CAMP_3D.blades.count`: a spec builds a sliver. */
    readonly share?: number;
    /** Ground nothing grows on (`campCoverKeepOut`). */
    readonly keepOut?: readonly WorldRect[];
}

export class CampBladeGrass implements CampLawn {
    /** `camp-3d-grass`, holding the one draw `camp-3d-grass:blades`. */
    readonly group = new THREE.Group();
    readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
    readonly meshes: readonly THREE.Mesh[];
    readonly field: CampBladeField;

    constructor(world: CampWorld, uniforms: FoliageUniforms, options: CampBladeGrassOptions) {
        const share = options.share ?? 1;
        const max = share > 0 ? Math.max(1, Math.round(CAMP_3D.blades.count * share)) : 0;
        this.field = scatterCampBlades(world, options.seed, max, options.keepOut);
        const strip = bladeStrip();
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(strip.position, 3));
        geometry.setIndex(new THREE.BufferAttribute(strip.index, 1));
        const { count, root, shape, colour, ground } = this.field;
        geometry.setAttribute('aRoot', new THREE.InstancedBufferAttribute(root.subarray(0, Math.max(1, count) * 4), 4));
        geometry.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape.subarray(0, Math.max(1, count) * 4), 4, true));
        geometry.setAttribute('aColour', new THREE.InstancedBufferAttribute(colour.subarray(0, Math.max(1, count) * 4), 4, true));
        geometry.setAttribute('aGround', new THREE.InstancedBufferAttribute(ground.subarray(0, Math.max(1, count) * 4), 4, true));
        geometry.instanceCount = 0;
        this.mesh = new THREE.Mesh(geometry, bladeGrassMaterial(uniforms));
        this.mesh.name = 'camp-3d-grass:blades';
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = true;
        // The blades span the whole valley, and the strip's own box is not theirs.
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
        this.meshes = [this.mesh];
        this.group.name = 'camp-3d-grass';
        this.group.add(this.mesh);
    }

    /** Draw at a setting: its share of the blades, or none on Light. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        const drawn = campGrassShown(settings) ? Math.floor(this.field.count * settings.foliageDensity) : 0;
        this.mesh.geometry.instanceCount = drawn;
        this.mesh.visible = drawn > 0;
    }

    /** Blades drawn now. */
    get count(): number {
        return this.mesh.visible ? this.mesh.geometry.instanceCount : 0;
    }

    /** Blades scattered: what the densest setting draws. */
    get scattered(): number {
        return this.field.count;
    }

    /** Triangles drawn now. */
    get triangles(): number {
        return this.count * BLADE_TRIANGLES;
    }

    dispose(): void {
        this.group.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
