import * as THREE from 'three';
import type { Pass } from 'three/addons/postprocessing/Pass.js';

import { BLOOM_HIGH_PASS_FRAGMENT, BLOOM_MAX_UNIFORM } from './bloom-prefilter';
import { stageGradeUniforms } from './stage-grade';

/**
 * The stage sets' post chain (ticket #3338's, the camp's until #4819 shared
 * it with the room): a multisampled half-float target, GTAO, bloom (only
 * the HDR highlights clear its threshold, and what it reads is made safe
 * first, `bloom-prefilter.ts`) and `OutputPass` for the
 * renderer's tone curve (the graded one, `stage-grade.ts`, whose uniform it
 * carries) and sRGB. Its passes are three's addons, loaded
 * here, the first time a view asks for the chain, and a view asks only when
 * a setting wants AO or bloom (`Camp3dScene.ensurePost`,
 * `Home3dScene.ensurePost`). So a preset with neither never downloads them,
 * and the view renders straight to the canvas instead. So does a GPU that
 * cannot draw into the half-float target (iOS audit A4): `createStagePost`
 * asks the context first (`halfFloatColorBuffers`) and answers `null`,
 * having built nothing, and the view keeps drawing straight. The chunk specs
 * (`camp-3d-chunk.spec.ts`, `home-3d-chunk.spec.ts`) hold this file and the
 * addons out of both views' chunks.
 *
 * Every number is the view's (`StagePostNumbers`: `CAMP_3D.post`,
 * `HOME_3D.post`). The AO pass's normal pass must not see cut-out cards,
 * billboards, glows or decals: a card would read as a solid quad and leave
 * a dark halo, and a decal or glow lying on a surface would lift it. The
 * view names them (`hiddenFromAo`), and the chain hides them for that pass
 * and shows them again after.
 *
 * A view may add one pass of its own right after the scene's, while the
 * scene's depth is still the buffer it reads (`afterScene`: the camp's
 * height mist, `camp-3d-post.ts`).
 *
 * A view whose look was tuned drawn straight (the room's) may keep its
 * display-space layers as they were (`afterOutput`). The chain blends in
 * linear light and tone-maps after, so a contact blob, an additive shaft
 * of light or a gold UI ring blended there reads differently from the same
 * layer blended over the finished picture, as a straight render does. Those
 * layers sit out the chain and are drawn after the output pass, straight
 * onto the canvas with the renderer's own curve, against the scene's depth
 * written back first. The backdrop (a `Color` background) is painted where
 * nothing was drawn, as a straight render clears it, rather than through
 * the curve. Neither takes AO or bloom.
 */

/** A view's post numbers: the target's samples, GTAO's and bloom's. */
export interface StagePostNumbers {
    readonly msaaSamples: number;
    readonly ambientOcclusion: {
        readonly radius: number;
        readonly distanceExponent: number;
        readonly thickness: number;
        readonly scale: number;
        readonly samples: number;
        /** How much of the AO is laid over the picture, 0 to 1 (`GTAOPass.blendIntensity`). */
        readonly blend: number;
    };
    readonly bloom: {
        readonly strength: number;
        readonly radius: number;
        readonly threshold: number;
        /**
         * The most luminance one texel may hand the bloom (linear, before
         * exposure), its hue kept (`bloom-prefilter.ts`): over the brightest
         * value the view writes on purpose, and a few times `threshold`.
         */
        readonly maxLuminance: number;
    };
}

export interface StagePostEffects {
    readonly ambientOcclusion: boolean;
    readonly bloom: boolean;
}

export interface StagePost {
    setSize(width: number, height: number, pixelRatio: number): void;
    setEffects(effects: StagePostEffects): void;
    render(deltaSeconds: number): void;
    dispose(): void;
}

/** A view's own pass after the scene's: set up each frame before the chain draws, freed with it. */
export interface StagePostExtraPass {
    readonly pass: Pass;
    beforeRender?(): void;
    dispose(): void;
}

export interface StagePostOptions {
    readonly numbers: StagePostNumbers;
    /** What the AO pass's normal pass must not see, read every frame: the view's cards, billboards, glows and decals. */
    readonly hiddenFromAo: () => readonly THREE.Object3D[];
    /**
     * The view's own pass, first after the scene's, which reads the scene's
     * depth (`depthTexture` on both of the composer's buffers). Built while
     * the addons load, so a pass with an addon of its own (the camp's
     * `ShaderPass`) adds no second round trip.
     */
    readonly afterScene?: () => Promise<StagePostExtraPass>;
    /**
     * The layers drawn after the output pass, as a straight render draws
     * them (see the file's note), read every frame; with it, the backdrop
     * is kept too. Absent (the camp): the whole scene goes through the
     * chain and its curve.
     */
    readonly afterOutput?: () => readonly THREE.Object3D[];
}

/**
 * Writes the scene's depth back into the canvas's depth buffer, and paints
 * the backdrop (raw sRGB, never through the curve) wherever that depth is
 * the far plane: what a straight render cleared to. Elsewhere it writes
 * alpha 0 over normal blending, which leaves the output pass's color.
 */
const RESTORE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const RESTORE_FRAGMENT = /* glsl */ `
uniform sampler2D tDepth;
uniform vec3 uBackdrop;
uniform float uPaint;
varying vec2 vUv;
void main() {
    float z = texture2D(tDepth, vUv).x;
    gl_FragDepth = z;
    gl_FragColor = vec4(uBackdrop, z >= 1.0 ? uPaint : 0.0);
}
`;

/**
 * The camera layer the layers after the output are drawn on, alone, for
 * that one draw: no view puts anything on it.
 */
export const STAGE_POST_AFTER_LAYER = 31;

/** GTAOPass's two visibility hooks, private in its typings. */
interface GtaoVisibility {
    _overrideVisibility(): void;
    _restoreVisibility(): void;
}

/**
 * Can this context draw into a half-float color buffer, the chain's target
 * (`HalfFloatType`, so `RGBA16F`)? WebGL2 makes that format renderable only
 * with `EXT_color_buffer_float` or `EXT_color_buffer_half_float`, and an
 * older iPhone's GPU may offer neither. three builds the target anyway, and
 * every frame drawn through it is an incomplete framebuffer: black. So it
 * needs one of the two extensions (asking for one is what enables it), and
 * then a 1x1 `RGBA16F` texture on a trial framebuffer, which must be
 * complete.
 *
 * It runs on the view's own context, between draws, and leaves the context
 * as it found it. The read and draw framebuffers and the active unit's
 * texture are bound back to what they were, so three's state cache still
 * holds, and the trial objects are deleted. Unknown (no WebGL2, a lost
 * context, a throw) means no.
 */
export function halfFloatColorBuffers(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
    const gl2 = gl as WebGL2RenderingContext;
    try {
        // WebGL1 has no RGBA16F, and three r185 never runs there anyway.
        if (typeof gl2.RGBA16F !== 'number' || gl2.isContextLost()) return false;
        if (!gl2.getExtension('EXT_color_buffer_float') && !gl2.getExtension('EXT_color_buffer_half_float')) return false;
        const drawFramebuffer = gl2.getParameter(gl2.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        const readFramebuffer = gl2.getParameter(gl2.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        const boundTexture = gl2.getParameter(gl2.TEXTURE_BINDING_2D) as WebGLTexture | null;
        const texture = gl2.createTexture();
        const framebuffer = gl2.createFramebuffer();
        try {
            gl2.bindTexture(gl2.TEXTURE_2D, texture);
            gl2.texStorage2D(gl2.TEXTURE_2D, 1, gl2.RGBA16F, 1, 1);
            gl2.bindFramebuffer(gl2.FRAMEBUFFER, framebuffer);
            gl2.framebufferTexture2D(gl2.FRAMEBUFFER, gl2.COLOR_ATTACHMENT0, gl2.TEXTURE_2D, texture, 0);
            return gl2.checkFramebufferStatus(gl2.FRAMEBUFFER) === gl2.FRAMEBUFFER_COMPLETE;
        } finally {
            gl2.bindFramebuffer(gl2.DRAW_FRAMEBUFFER, drawFramebuffer);
            gl2.bindFramebuffer(gl2.READ_FRAMEBUFFER, readFramebuffer);
            gl2.bindTexture(gl2.TEXTURE_2D, boundTexture);
            gl2.deleteFramebuffer(framebuffer);
            gl2.deleteTexture(texture);
        }
    } catch {
        return false;
    }
}

/**
 * The chain at the view's numbers, or `null` on a GPU that cannot draw into
 * its half-float target (`halfFloatColorBuffers`). That is asked first, so a
 * `null` has loaded no addon and built nothing, and the view draws straight.
 */
export async function createStagePost(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    options: StagePostOptions,
): Promise<StagePost | null> {
    if (!halfFloatColorBuffers(renderer.getContext())) return null;
    const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { OutputPass }, { FullScreenQuad }, afterScene] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/GTAOPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'),
        import('three/addons/postprocessing/OutputPass.js'),
        import('three/addons/postprocessing/Pass.js'),
        options.afterScene?.() ?? null,
    ]);
    const { numbers, hiddenFromAo, afterOutput } = options;
    // The scene's depth as a texture, for a pass after the scene's; the composer's second buffer clones it.
    const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: numbers.msaaSamples,
        depthTexture: new THREE.DepthTexture(1, 1),
    });
    const composer = new EffectComposer(renderer, target);
    const scenePass = new RenderPass(scene, camera);
    // The buffer the scene drew into this frame: the composer swaps its two between frames
    // whenever an odd number of passes swap (bloom alone), so it is read here, not assumed.
    let sceneDepth: THREE.DepthTexture | null = null;
    const renderScene = scenePass.render.bind(scenePass);
    scenePass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
        sceneDepth = readBuffer.depthTexture;
        renderScene(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    };
    composer.addPass(scenePass);
    if (afterScene) composer.addPass(afterScene.pass);

    const ao = numbers.ambientOcclusion;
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

    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), numbers.bloom.strength, numbers.bloom.radius, numbers.bloom.threshold);
    // What the bloom reads, made safe (`bloom-prefilter.ts`): three's high pass hands a NaN, an Inf or one
    // pixel a thousand times too bright straight to the blur, which spreads it into a block or an orb.
    const highPass = bloom.materialHighPassFilter;
    highPass.uniforms[BLOOM_MAX_UNIFORM] = { value: numbers.bloom.maxLuminance };
    highPass.fragmentShader = BLOOM_HIGH_PASS_FRAGMENT;
    highPass.needsUpdate = true;
    composer.addPass(bloom);
    const output = new OutputPass();
    // The curve runs here at High and Ultra: the graded one reads the stage's grade (`stage-grade.ts`).
    Object.assign(output.material.uniforms, stageGradeUniforms());
    composer.addPass(output);

    const restoreMaterial = new THREE.ShaderMaterial({
        uniforms: { tDepth: { value: null }, uBackdrop: { value: new THREE.Color() }, uPaint: { value: 0 } },
        vertexShader: RESTORE_VERTEX,
        fragmentShader: RESTORE_FRAGMENT,
        transparent: true,
        depthTest: true,
        depthFunc: THREE.AlwaysDepth,
        depthWrite: true,
        toneMapped: false,
    });
    const restoreQuad = new FullScreenQuad(restoreMaterial);
    const lifted: THREE.Object3D[] = [];
    const onLayer: THREE.Object3D[] = [];
    const cameraLayers = new THREE.Layers();

    /**
     * The layers that sit the chain out (`afterOutput`), drawn straight onto
     * the canvas over its output: the scene's depth and backdrop first, then
     * the scene again through a camera that sees only those layers (their
     * children with them) and the lights, so three lights them and sorts them
     * as a straight render does. A camera layer rather than hiding the rest,
     * because a layer may hang under a piece it does not draw with (a hover
     * ring under its piece). The shadow map is not drawn again for it.
     */
    const drawAfterOutput = (objects: readonly THREE.Object3D[]): void => {
        const { autoClear } = renderer;
        const shadows = renderer.shadowMap.autoUpdate;
        cameraLayers.mask = camera.layers.mask;
        const background = scene.background;
        try {
            renderer.autoClear = false;
            renderer.shadowMap.autoUpdate = false;
            renderer.setRenderTarget(null);
            renderer.clearDepth();
            const u = restoreMaterial.uniforms;
            u['tDepth'].value = sceneDepth;
            const backdrop = (background as THREE.Color | null)?.isColor ? (background as THREE.Color) : null;
            u['uPaint'].value = backdrop ? 1 : 0;
            if (backdrop) (u['uBackdrop'].value as THREE.Color).copy(backdrop).convertLinearToSRGB();
            restoreQuad.render(renderer);
            const join = (node: THREE.Object3D) => {
                if (node.layers.isEnabled(STAGE_POST_AFTER_LAYER)) return;
                node.layers.enable(STAGE_POST_AFTER_LAYER);
                onLayer.push(node);
            };
            for (const object of objects) object.traverse(join);
            scene.traverse(node => {
                if ((node as THREE.Light).isLight) join(node);
            });
            camera.layers.set(STAGE_POST_AFTER_LAYER);
            // A color background clears the canvas whatever `autoClear` says (three's `WebGLBackground`): held off for this draw.
            scene.background = null;
            renderer.render(scene, camera);
        } finally {
            scene.background = background;
            for (const node of onLayer.splice(0)) node.layers.disable(STAGE_POST_AFTER_LAYER);
            camera.layers.mask = cameraLayers.mask;
            renderer.autoClear = autoClear;
            renderer.shadowMap.autoUpdate = shadows;
        }
    };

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
            afterScene?.beforeRender?.();
            if (!afterOutput) {
                composer.render(deltaSeconds);
                return;
            }
            const objects = afterOutput();
            for (const object of objects) {
                if (!object.visible) continue;
                object.visible = false;
                lifted.push(object);
            }
            try {
                composer.render(deltaSeconds);
            } finally {
                for (const object of lifted.splice(0)) object.visible = true;
            }
            if (objects.length > 0 || scene.background) drawAfterOutput(objects);
        },
        dispose: () => {
            afterScene?.dispose();
            restoreQuad.dispose();
            restoreMaterial.dispose();
            gtao.dispose();
            bloom.dispose();
            output.dispose();
            composer.dispose();
            target.dispose();
        },
    };
}
