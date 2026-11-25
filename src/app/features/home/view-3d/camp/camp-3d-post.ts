import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_MIST } from '../../config/camp-3d-atmosphere.config';

/**
 * The camp's post chain (ticket #3338), the slice's: a 4× MSAA half-float
 * target, GTAO, bloom (only the HDR highlights clear its threshold) and
 * `OutputPass` for ACES and sRGB. Its passes are three's addons, loaded only
 * when a setting first asks for AO or bloom (`Camp3dScene.ensurePost`), so
 * Low never downloads them; with both off the scene renders straight to
 * the canvas instead.
 *
 * The AO pass's normal pass must not see cut-out cards, billboards, the sky
 * or the water: a card would read as a solid quad and leave a dark halo. It
 * hides them for that pass and shows them again after.
 *
 * The height mist (2026-11-24, `camp-3d-atmosphere.config.ts`) is the
 * first pass after the scene's, while the scene's depth is still the target
 * it reads: the exponential height fog integrated along each pixel's ray,
 * `density × e^(-falloff × h)` with `h` the height over the camp's water,
 * in the haze's colour, at most `CAMP_3D_MIST.maxOpacity` of the pixel. So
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

export interface CampPostEffects {
    readonly ambientOcclusion: boolean;
    readonly bloom: boolean;
}

export interface CampPost {
    setSize(width: number, height: number, pixelRatio: number): void;
    setEffects(effects: CampPostEffects): void;
    render(deltaSeconds: number): void;
    dispose(): void;
}

/** GTAOPass's two visibility hooks, private in its typings. */
interface GtaoVisibility {
    _overrideVisibility(): void;
    _restoreVisibility(): void;
}

export async function createCampPost(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    hiddenFromAo: () => readonly THREE.Object3D[],
    mist: CampMist,
    /** The camp's water level: the mist's floor. */
    floorY: number,
): Promise<CampPost> {
    const [{ EffectComposer }, { RenderPass }, { ShaderPass }, { GTAOPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/ShaderPass.js'),
        import('three/addons/postprocessing/GTAOPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'),
        import('three/addons/postprocessing/OutputPass.js'),
    ]);
    const { post } = CAMP_3D;
    // The scene's depth as a texture, for the mist; the composer's second buffer clones it.
    const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: post.msaaSamples,
        depthTexture: new THREE.DepthTexture(1, 1),
    });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));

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
    composer.addPass(mistPass);

    const ao = post.ambientOcclusion;
    const gtao = new GTAOPass(scene, camera, 1, 1);
    gtao.updateGtaoMaterial({ radius: ao.radius, distanceExponent: ao.distanceExponent, thickness: ao.thickness, scale: ao.scale, samples: ao.samples });
    gtao.blendIntensity = ao.blend;
    const hooks = gtao as unknown as GtaoVisibility;
    const override = hooks._overrideVisibility.bind(gtao);
    const restore = hooks._restoreVisibility.bind(gtao);
    const hidden: THREE.Object3D[] = [];
    hooks._overrideVisibility = () => {
        override();
        for (const object of hiddenFromAo()) {
            if (!object.visible) continue;
            object.visible = false;
            hidden.push(object);
        }
    };
    hooks._restoreVisibility = () => {
        restore();
        for (const object of hidden.splice(0)) object.visible = true;
    };
    composer.addPass(gtao);

    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), post.bloom.strength, post.bloom.radius, post.bloom.threshold);
    composer.addPass(bloom);
    const output = new OutputPass();
    composer.addPass(output);

    return {
        setSize: (width, height, pixelRatio) => {
            composer.setPixelRatio(pixelRatio);
            composer.setSize(width, height);
        },
        setEffects: ({ ambientOcclusion, bloom: glow }) => {
            gtao.enabled = ambientOcclusion;
            bloom.enabled = glow;
        },
        render: deltaSeconds => {
            const u = mistPass.uniforms;
            mistPass.enabled = mist.mistDensity > 0;
            u['uDensity'].value = mist.mistDensity;
            u['uFloor'].value = floorY;
            u['uColour'].value.copy(mist.haze);
            composer.render(deltaSeconds);
        },
        dispose: () => {
            mistPass.dispose();
            gtao.dispose();
            bloom.dispose();
            output.dispose();
            composer.dispose();
            target.dispose();
        },
    };
}
