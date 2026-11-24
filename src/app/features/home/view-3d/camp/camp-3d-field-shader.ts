import type * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';

/**
 * The field plants' program over three's Lambert: the blade lawn's
 * (`camp-3d-blade-grass.ts`) and its ground cover's
 * (`camp-3d-ground-cover.ts`). Each plant brings its own GLSL at the same
 * anchors (`BLADE_SHADER_ANCHORS`), and this file brings what they share:
 * both faces lit by the plant's own normal, and the sun through it. Its own
 * file so the ground cover's chunk takes it without the blades' (the blades'
 * chunk asks for the cover's, and a cycle would bind the two, even through
 * a dynamic import: `scripts/check-import-cycles.mjs`).
 */

/** The heaviest sway weight a plant's byte holds: a byte of 255 is this times the field wind. */
export const SWAY_MAX = 2;

const f = (n: number) => n.toFixed(4);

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
// `along` is how far up the plant the fragment is, 0..1.
function fieldBackLight(along: string): string {
    return /* glsl */ `
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb
    * (${f(CAMP_3D.blades.back)} * ${along} * pow(max(dot(normalize(vViewPosition), -directLight.direction), 0.0), 2.0));
#endif
`;
}

/** The shader program `onBeforeCompile` hands over: what a patch rewrites. */
export interface LambertShader {
    vertexShader: string;
    fragmentShader: string;
    uniforms: Record<string, THREE.IUniform>;
}

/**
 * A plant drawn on the blades' program (`patchFieldShader`): its own GLSL
 * at the same anchors of three's Lambert (`BLADE_SHADER_ANCHORS`).
 */
export interface FieldShaderParts {
    /** Vertex declarations (its attributes, uniforms and varyings), after three's `common`. */
    readonly vertexPars: string;
    /** In place of `beginnormal_vertex`: builds the plant's vertex, declaring `objectNormal`. */
    readonly vertexBody: string;
    /** The vertex's point the body made: `begin_vertex` becomes `vec3 transformed = <it>;`. */
    readonly transformed: string;
    /** Fragment declarations, after three's `common`. */
    readonly fragmentPars: string;
    /** In place of `color_fragment`: scales `diffuseColor.rgb` by the plant's colour. */
    readonly colour: string;
    /** How far up the plant a fragment is, 0..1: the back-light's share there. */
    readonly backAlong: string;
}

/**
 * Three's Lambert program as a field plant's: the blades', and the ground
 * cover's (`camp-3d-ground-cover.ts`), so the sun, the sky's light by time
 * of day, the fog, the shadow map, both faces lit by the plant's own
 * normal and the back-light through it are one program's, the same for both.
 */
export function patchFieldShader(shader: LambertShader, uniforms: Record<string, THREE.IUniform>, parts: FieldShaderParts): void {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${parts.vertexPars}`)
        .replace('#include <beginnormal_vertex>', parts.vertexBody)
        .replace('#include <begin_vertex>', `vec3 transformed = ${parts.transformed};`);
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${parts.fragmentPars}`)
        .replace('#include <color_fragment>', parts.colour)
        .replace('#include <normal_fragment_begin>', NORMAL_BEGIN)
        .replace('#include <lights_fragment_end>', fieldBackLight(parts.backAlong));
}
