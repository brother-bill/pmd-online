import * as THREE from 'three';

import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampSurface, CampWorld } from './camp-world';
import { CAMP_GROUND_NOISE_GLSL } from './camp-noise-glsl';
import { guardVertexColor, VERTEX_COLOR_MAX } from '../../../../shared/lib/three/varying-domain';

/**
 * The camp's ground as ONE mesh (ticket #3338): the slice's terrain, vertex
 * coloured (grass, dirt, rock, sand and mud blended by the world's rules,
 * no texture and so no tiling), lit by Lambert, receiving the sun's shadow.
 *
 * The grid is a tensor grid: one vertex per heightmap texel corner across
 * the camp, so the ground drawn under the walker is the heightfield's own
 * (step 3's painting drape had the same rule; this replaces it), and
 * `coarseStep` apart outside it, out to `size`. One geometry, one
 * material, one draw call.
 *
 * **Detail** (`CAMP_3D.groundDetail`), in the same draw. Each vertex
 * carries its colour twice, with none of the dirt (`color`) and with all
 * of it (`aDirtColour`), and what lies there by share (`aSurface`: dirt,
 * rock, sand, mud; `CampWorld.groundPaint`). The fragment mixes the two by
 * the dirt weight, made crisp near the camera (jittered by noise, so a
 * path's edge wanders as a painted one does, and antialiased by its own
 * screen derivative), then lays a grain on each surface by its share, so
 * the biome's colours stay the vertex blend's and only vary about it. On
 * the desktop model tiers (`campGroundDetail`) the grain also bumps the
 * light. Past `fadeTo` it is the plain vertex blend again.
 *
 * **Grit**, the fidelity pass of #4819 (doc 67 §14.11): a third, finer
 * octave (`grainScale[2]`) on every tier, so the ground near the lens
 * carries detail as fine as the screen draws, as the models' textures do
 * (the material audit: the ground's colour is sampled 4 times a unit, the
 * models' textures 360 px a unit and up). It fades out by its own screen
 * footprint wherever a lattice cell falls under `gritPx` px, so it never
 * shimmers, and by the same distance fade as the grain. On bare ground it
 * also raises a few lighter pebbles; and the grain moves the colour's
 * saturation about the vertex blend's as well as its brightness
 * (`chroma`), as a painted texture's does.
 */

export interface CampGround {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
    /** The detail's level, live: a define, so a change recompiles the one program. */
    setDetail(level: CampGroundDetail): void;
    dispose(): void;
}

export interface CampGroundOptions {
    /** The mesh's side, world units, centred on the camp. */
    readonly size: number;
    /** Vertex spacing outside the camp. */
    readonly coarseStep: number;
    /** The detail's level; absent, the full one. */
    readonly detail?: CampGroundDetail;
}

/**
 * How much of the ground's detail a tier draws: 1 is the crisp dirt edge
 * and the grain (two noise taps a fragment near the camera), 2 adds the
 * grain's bump in the light (two taps more and a normal).
 */
export type CampGroundDetail = 1 | 2;

/** The phone model tier (Low, Medium and the software row) draws the grain flat; the desktop tiers bump it. */
export function campGroundDetail(settings: Pick<GraphicsSettings, 'modelTier'>): CampGroundDetail {
    return settings.modelTier === 'phone' ? 1 : 2;
}

const GRIT = CAMP_3D.groundDetail;
const f = (n: number) => n.toFixed(4);

const VERTEX_PARS = /* glsl */ `
attribute vec3 aDirtColour;
attribute vec4 aSurface;
varying vec3 vDirtColour;
varying vec4 vSurface;
varying vec2 vGroundXZ;
`;

const VERTEX = /* glsl */ `
vDirtColour = aDirtColour;
vSurface = aSurface;
vGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
`;

// (GLSL notes, kept out of the shipped string:)
// The fine grain's lattice turned off the yard's grid, so its cells never line up with the cells.
const FRAGMENT_PARS = /* glsl */ `
varying vec3 vDirtColour;
varying vec4 vSurface;
varying vec2 vGroundXZ;
uniform vec2 uGroundFade;
uniform vec3 uGroundGrain;
uniform float uGroundJitter;
uniform float uGroundBump;
${CAMP_GROUND_NOISE_GLSL}
const mat2 CG_TURN = mat2(0.8, -0.6, 0.6, 0.8);
const mat2 CG_TURN_GRIT = mat2(0.6, 0.8, -0.8, 0.6);
float cgFine(vec2 p) {
    return campGroundNoise(CG_TURN * (p * uGroundGrain.y) + 13.7);
}
float cgGrit(vec2 p) {
    return campGroundNoise(CG_TURN_GRIT * (p * uGroundGrain.z) - 41.3);
}
`;

/** In place of three's `color_fragment`: the two colours mixed by the crisp dirt, and the grain. */
// (GLSL notes, kept out of the shipped string:)
// Outside the branch: a derivative in non-uniform control flow is undefined.
// Past the fade nothing is left of the detail, so the far hills skip its noise.
// Grass warms a little where its grain is high: a dry tip, not a new colour.
// The grit's weight is its lattice's cells per px (outside the branch too):
// whole above 1/gritPx, none by twice that.
// The chroma is a saturation about the colour's own luminance, never a hue.
// The shares and both colors are read inside what their vertices hold
// (`varying-domain.ts`): on a crest a ground triangle is a sliver under the
// post chain's MSAA, and a share or a color read past its vertices there
// came out many times over, or under black. `vColor` is guarded where it is
// declared (`guardVertexColor`).
const FRAGMENT_COLOUR = /* glsl */ `
float cgNear = 1.0 - smoothstep(uGroundFade.x, uGroundFade.y, length(vViewPosition));
vec2 cgP = vGroundXZ;
vec4 cgSurface = clamp(vSurface, 0.0, 1.0);
float cgDirt = cgSurface.x;
float cgSoft = max(fwidth(cgDirt) * 1.5, 0.04);
vec2 cgGritPx = fwidth(cgP * uGroundGrain.z);
float cgGritW = cgNear * (1.0 - smoothstep(${f(1 / GRIT.gritPx)}, ${f(2 / GRIT.gritPx)}, max(cgGritPx.x, cgGritPx.y)));
float cgN1 = 0.5;
float cgN2 = 0.5;
if (cgNear > 0.0) {
    cgN1 = campGroundNoise(cgP * uGroundGrain.x);
    cgN2 = cgFine(cgP);
    float cgCrisp = smoothstep(0.5 - cgSoft, 0.5 + cgSoft, cgDirt + ((cgN1 - 0.5) + (cgN2 - 0.5) * 0.35) * uGroundJitter);
    cgDirt = mix(cgDirt, cgCrisp, cgNear);
}
vec3 cgColour = mix(vColor.rgb, clamp(vDirtColour, 0.0, ${f(VERTEX_COLOR_MAX)}), cgDirt);
float cgOther = min(cgSurface.y + cgSurface.z + cgSurface.w, 1.0);
float cgGrass = (1.0 - cgDirt) * (1.0 - cgOther);
float cgBare = cgDirt * (1.0 - cgOther);
if (cgNear > 0.0) {
    float cgTone = cgGrass * ((cgN1 - 0.5) * 0.16 + (cgN2 - 0.5) * 0.08)
        + cgBare * ((cgN2 - 0.5) * 0.18 + (cgN1 - 0.5) * 0.1)
        + cgSurface.y * ((cgN1 - 0.5) * 0.12 + (cgN2 - 0.5) * 0.2)
        + cgSurface.z * (cgN2 - 0.5) * 0.08
        - cgSurface.w * smoothstep(0.35, 0.75, cgN1) * 0.14;
    float cgG3 = cgGritW > 0.0 ? (cgGrit(cgP) - 0.5) * cgGritW : 0.0;
    cgTone += cgGrass * cgG3 * ${f(GRIT.grit.grass)}
        + cgBare * (cgG3 * ${f(GRIT.grit.dirt)} + smoothstep(0.3, 0.42, cgG3) * ${f(GRIT.grit.pebbles)})
        + cgSurface.y * cgG3 * ${f(GRIT.grit.rock)}
        + cgSurface.z * cgG3 * ${f(GRIT.grit.sand)};
    cgColour *= 1.0 + cgTone * cgNear;
    cgColour.r *= 1.0 + cgGrass * (cgN1 - 0.5) * 0.08 * cgNear;
    float cgLum = dot(cgColour, vec3(0.2126, 0.7152, 0.0722));
    cgColour = max(mix(vec3(cgLum), cgColour, 1.0 + ((cgN1 - 0.5) + cgG3 * 0.5) * ${f(GRIT.chroma)} * cgNear * (1.0 - cgOther * 0.5)), 0.0);
}
diffuseColor.rgb *= cgColour;
`;

/** After three's `normal_fragment_maps`, desktop tiers only: the fine grain bumps the view-space normal. */
const FRAGMENT_BUMP = /* glsl */ `
#if CAMP_GROUND_DETAIL > 1
if (cgNear > 0.0) {
    float cgE = 0.04;
    float cgHx = cgFine(cgP + vec2(cgE, 0.0));
    float cgHz = cgFine(cgP + vec2(0.0, cgE));
    float cgK = (cgGrass * 0.35 + cgBare * 0.6 + cgSurface.y * 0.9 + cgSurface.z * 0.25) * cgNear * uGroundBump;
    vec2 cgSlope = vec2(cgHx - cgN2, cgHz - cgN2) / cgE * cgK;
    normal = normalize(normal - mat3(viewMatrix) * vec3(cgSlope.x, 0.0, cgSlope.y));
}
#endif
`;

/** The anchors in three's Lambert shaders the patch hangs off, for a spec to hold against a three bump. */
export const CAMP_GROUND_ANCHORS = {
    vertex: ['#include <common>', '#include <begin_vertex>'],
    fragment: ['#include <common>', '#include <color_fragment>', '#include <normal_fragment_maps>'],
} as const;

export interface CampGroundUniforms {
    readonly uGroundFade: THREE.IUniform<THREE.Vector2>;
    readonly uGroundGrain: THREE.IUniform<THREE.Vector3>;
    readonly uGroundJitter: THREE.IUniform<number>;
    readonly uGroundBump: THREE.IUniform<number>;
}

export function campGroundUniforms(config = CAMP_3D.groundDetail): CampGroundUniforms {
    return {
        uGroundFade: { value: new THREE.Vector2(config.fadeFrom, config.fadeTo) },
        uGroundGrain: { value: new THREE.Vector3(config.grainScale[0], config.grainScale[1], config.grainScale[2]) },
        uGroundJitter: { value: config.edgeJitter },
        uGroundBump: { value: config.bump },
    };
}

/** Three's Lambert program with the ground's detail in it (`onBeforeCompile`'s body, exported for its spec). */
export function patchCampGroundShader(shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, uniforms: CampGroundUniforms): void {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
        .replace('#include <color_fragment>', FRAGMENT_COLOUR)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAGMENT_BUMP}`);
    shader.fragmentShader = guardVertexColor(shader.fragmentShader);
}

/** The ground's material: vertex-coloured Lambert, patched, at `level`. */
export function campGroundMaterial(level: CampGroundDetail, uniforms: CampGroundUniforms = campGroundUniforms()): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    material.defines = { CAMP_GROUND_DETAIL: level };
    material.onBeforeCompile = shader => patchCampGroundShader(shader, uniforms);
    material.customProgramCacheKey = () => 'camp-ground';
    return material;
}

/**
 * Grid lines along one axis: every `fine` across the camp, `lo` to `hi`,
 * then `coarse` apart out to `from` and `to`. Past `near` of the camp each
 * step is an eighth longer than the last, up to `far`: a hill on the horizon
 * drawn as finely as one by the fence was most of a phone's triangles.
 */
export function gridLines(from: number, lo: number, hi: number, to: number, fine: number, coarse: number): number[] {
    const { near, far } = CAMP_3D.world;
    const out = (reach: number): number[] => {
        const steps: number[] = [];
        for (let at = 0, step = coarse; at < reach - 1e-6; steps.push(at)) {
            if (at > near) step = Math.max(coarse, Math.min(far, step * 1.125));
            at += step;
        }
        return steps;
    };
    const steps = Math.round((hi - lo) / fine);
    return [
        ...out(lo - from).reverse().map(at => lo - at),
        ...Array.from({ length: steps + 1 }, (_, k) => lo + k * fine),
        ...out(to - hi).map(at => hi + at),
    ];
}

export function buildCampGround(world: CampWorld, options: CampGroundOptions): CampGround {
    const { camp, centre, field } = world;
    const fine = field.texelPx * field.worldPerPx;
    const half = options.size / 2;
    const xs = gridLines(centre.x - half, camp.x0, camp.x1, centre.x + half, fine, options.coarseStep);
    const zs = gridLines(centre.z - half, camp.z0, camp.z1, centre.z + half, fine, options.coarseStep);
    const cols = xs.length;
    const rows = zs.length;

    const positions = new Float32Array(cols * rows * 3);
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const at = (j * cols + i) * 3;
            positions[at] = xs[i];
            positions[at + 1] = world.heightAt(xs[i], zs[j]);
            positions[at + 2] = zs[j];
        }
    }
    const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
    let n = 0;
    for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
            const a = j * cols + i;
            const b = a + cols;
            // Counter-clockwise seen from above (+y): a → b → a+1, b → b+1 → a+1.
            index[n++] = a; index[n++] = b; index[n++] = a + 1;
            index[n++] = b; index[n++] = b + 1; index[n++] = a + 1;
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeVertexNormals();

    const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
    const count = cols * rows;
    const bare = new Float32Array(count * 3);
    const dirt = new Float32Array(count * 3);
    // Shares in a byte each: the edge's threshold is 0.5, a 255th apart is plenty.
    const surfaces = new Uint8Array(count * 4);
    const bareColour = new THREE.Color();
    const dirtColour = new THREE.Color();
    const surface: CampSurface = { dirt: 0, rock: 0, sand: 0, mud: 0 };
    const byte = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 255);
    for (let v = 0; v < count; v++) {
        world.groundPaint(positions[v * 3], positions[v * 3 + 2], 1 - normals.getY(v), bareColour, dirtColour, surface);
        bare[v * 3] = bareColour.r;
        bare[v * 3 + 1] = bareColour.g;
        bare[v * 3 + 2] = bareColour.b;
        dirt[v * 3] = dirtColour.r;
        dirt[v * 3 + 1] = dirtColour.g;
        dirt[v * 3 + 2] = dirtColour.b;
        surfaces[v * 4] = byte(surface.dirt);
        surfaces[v * 4 + 1] = byte(surface.rock);
        surfaces[v * 4 + 2] = byte(surface.sand);
        surfaces[v * 4 + 3] = byte(surface.mud);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(bare, 3));
    geometry.setAttribute('aDirtColour', new THREE.BufferAttribute(dirt, 3));
    geometry.setAttribute('aSurface', new THREE.BufferAttribute(surfaces, 4, true));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const material = campGroundMaterial(options.detail ?? 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'camp-3d-ground';
    mesh.receiveShadow = true;
    return {
        mesh,
        setDetail: level => {
            if (material.defines!['CAMP_GROUND_DETAIL'] === level) return;
            material.defines!['CAMP_GROUND_DETAIL'] = level;
            material.needsUpdate = true;
        },
        dispose: () => disposeObject(mesh),
    };
}
