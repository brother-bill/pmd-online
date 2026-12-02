import * as THREE from 'three';

import { createStagePost, type StagePost, type StagePostEffects, type StagePostExtraPass } from '../../../../shared/lib/three/stage-post';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_MIST } from '../../config/camp-3d-atmosphere.config';

/**
 * The camp's post chain (ticket #3338): the stage sets' shared chain
 * (`shared/lib/three/stage-post.ts`, #4819: a 4x MSAA half-float target,
 * GTAO, bloom and `OutputPass` for ACES and sRGB) at the camp's numbers
 * (`CAMP_3D.post`), with the camp's height mist as its pass after the
 * scene's. This file is its own lazy chunk (`Camp3dScene.loadPost`), asked
 * for only when a setting first wants AO or bloom, so Low never downloads
 * it; with both off the scene renders straight to the canvas instead, and
 * so it does on a GPU without half-float targets (the chain answers `null`).
 *
 * What the AO pass's normal pass must not see is the camp's list
 * (`Camp3dScene.hiddenFromAo`): cut-out cards, billboards, the sky and the
 * water.
 *
 * The height mist (2026-11-24, `camp-3d-atmosphere.config.ts`) is the
 * first pass after the scene's, while the scene's depth is still the target
 * it reads: the exponential height fog integrated along each pixel's ray,
 * `density × e^(-falloff × h)` with `h` the height over the camp's water,
 * in the haze's color, at most `CAMP_3D_MIST.maxOpacity` of the pixel. So
 * it lies thick in hollows and over water and thin on high ground. The
 * first `CAMP_3D_MIST.start` units of each ray are clear, so the yard the
 * camera frames stays crisp. The sky
 * (nothing drawn, depth 1) takes none. The water writes no depth, so a
 * point seen below the water's level is the bed through the surface: the
 * ray is cut where it crosses that level. A density of 0 turns the pass off.
 */

/** What the mist reads each frame from the camp's look: the haze (linear, working space) and its density now. */
export interface CampMist {
    readonly haze: THREE.Color;
    readonly mistDensity: number;
}

const MIST_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MIST_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform mat4 uViewInv;
uniform vec3 uCam;
uniform vec3 uColour;
uniform float uDensity;
uniform float uFalloff;
uniform float uFloor;
uniform float uMax;
uniform float uStart;
varying vec2 vUv;
void main() {
    vec4 col = texture2D(tDiffuse, vUv);
    float z = texture2D(tDepth, vUv).x;
    if (z >= 1.0) { gl_FragColor = col; return; }
    vec4 v = uProjInv * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
    vec3 p = (uViewInv * vec4(v.xyz / v.w, 1.0)).xyz;
    float d = distance(p, uCam);
    float h0 = max(uCam.y - uFloor, 0.0);
    float h1 = p.y - uFloor;
    if (h1 < 0.0) { d *= h0 / (h0 - h1); h1 = 0.0; }
    if (d <= uStart) { gl_FragColor = col; return; }
    h0 = mix(h0, h1, uStart / d);
    d -= uStart;
    float e0 = exp(-uFalloff * h0);
    float dh = h1 - h0;
    float k = abs(dh) > 1e-3 ? (e0 - exp(-uFalloff * h1)) / (uFalloff * dh) : e0;
    float m = min(uMax, 1.0 - exp(-uDensity * d * k));
    gl_FragColor = vec4(mix(col.rgb, uColour, m), col.a);
}
`;

export type CampPostEffects = StagePostEffects;

export type CampPost = StagePost;

export async function createCampPost(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    hiddenFromAo: () => readonly THREE.Object3D[],
    mist: CampMist,
    /** The camp's water level: the mist's floor. */
    floorY: number,
): Promise<CampPost | null> {
    return createStagePost(renderer, scene, camera, {
        numbers: CAMP_3D.post,
        hiddenFromAo,
        afterScene: () => campMistPass(camera, mist, floorY),
    });
}

/** The height mist's pass, loaded beside the shared chain's addons. */
async function campMistPass(camera: THREE.Camera, mist: CampMist, floorY: number): Promise<StagePostExtraPass> {
    const { ShaderPass } = await import('three/addons/postprocessing/ShaderPass.js');
    const mistPass = new ShaderPass({
        uniforms: {
            tDiffuse: { value: null },
            tDepth: { value: null },
            uProjInv: { value: new THREE.Matrix4() },
            uViewInv: { value: new THREE.Matrix4() },
            uCam: { value: new THREE.Vector3() },
            uColour: { value: new THREE.Color() },
            uDensity: { value: 0 },
            uFalloff: { value: CAMP_3D_MIST.falloff },
            uFloor: { value: 0 },
            uMax: { value: CAMP_3D_MIST.maxOpacity },
            uStart: { value: CAMP_3D_MIST.start },
        },
        vertexShader: MIST_VERTEX,
        fragmentShader: MIST_FRAGMENT,
    });
    // The scene's pass drew into the buffer this pass reads: its depth is that buffer's,
    // seen by the camera as it stood for that draw. (ShaderPass copies the uniforms it is given.)
    const renderMist = mistPass.render.bind(mistPass);
    mistPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
        const u = mistPass.uniforms;
        u['tDepth'].value = readBuffer.depthTexture;
        u['uProjInv'].value.copy(camera.projectionMatrixInverse);
        u['uViewInv'].value.copy(camera.matrixWorld);
        u['uCam'].value.setFromMatrixPosition(camera.matrixWorld);
        renderMist(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    };
    return {
        pass: mistPass,
        beforeRender: () => {
            const u = mistPass.uniforms;
            mistPass.enabled = mist.mistDensity > 0;
            u['uDensity'].value = mist.mistDensity;
            u['uFloor'].value = floorY;
            u['uColour'].value.copy(mist.haze);
        },
        dispose: () => mistPass.dispose(),
    };
}
