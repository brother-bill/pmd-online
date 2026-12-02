import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LuminosityHighPassShader } from 'three/addons/shaders/LuminosityHighPassShader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BLOOM_HIGH_PASS_FRAGMENT, BLOOM_HIGH_PASS_UNIFORMS, BLOOM_MAX_UNIFORM } from './bloom-prefilter';
import { createStagePost, halfFloatColorBuffers, STAGE_POST_AFTER_LAYER, type StagePostNumbers, type StagePostOptions } from './stage-post';

/**
 * The stage sets' post chain (#4819: the camp's, shared with the room):
 * the view's own numbers, an AO normal pass that never sees what the view
 * names, a pass of the view's own after the scene's, and the layers a view
 * keeps out of the chain, drawn after its output as a straight render
 * draws them. Built on a renderer with no GPU: the passes' set-up needs
 * none, and the composer's draw is held.
 */

const NUMBERS: StagePostNumbers = {
    msaaSamples: 2,
    ambientOcclusion: { radius: 0.3, distanceExponent: 1.25, thickness: 0.5, scale: 1, samples: 8, blend: 0.6 },
    bloom: { strength: 0.3, radius: 0.4, threshold: 0.9, maxLuminance: 3.5 },
};

/** WebGL2's constants the half-float probe reads. */
const GL = {
    TEXTURE_2D: 0x0de1,
    RGBA16F: 0x881a,
    FRAMEBUFFER: 0x8d40,
    DRAW_FRAMEBUFFER: 0x8ca9,
    READ_FRAMEBUFFER: 0x8ca8,
    DRAW_FRAMEBUFFER_BINDING: 0x8ca6,
    READ_FRAMEBUFFER_BINDING: 0x8caa,
    TEXTURE_BINDING_2D: 0x8069,
    COLOR_ATTACHMENT0: 0x8ce0,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    FRAMEBUFFER_INCOMPLETE_ATTACHMENT: 0x8cd6,
} as const;

/**
 * A WebGL2 context for the half-float probe: it offers `extensions`,
 * answers `status` for the trial framebuffer, and records its bindings.
 */
function context(extensions: readonly string[] = ['EXT_color_buffer_float'], status: number = GL.FRAMEBUFFER_COMPLETE) {
    const sceneTarget = { name: 'scene target' };
    const readTarget = { name: 'read target' };
    const sceneTexture = { name: 'scene texture' };
    const trialTexture = { name: 'trial texture' };
    const trialFramebuffer = { name: 'trial framebuffer' };
    const bindings = new Map<number, unknown>([
        [GL.DRAW_FRAMEBUFFER_BINDING, sceneTarget],
        [GL.READ_FRAMEBUFFER_BINDING, readTarget],
        [GL.TEXTURE_BINDING_2D, sceneTexture],
    ]);
    const gl = {
        ...GL,
        isContextLost: vi.fn(() => false),
        getExtension: vi.fn((name: string) => (extensions.includes(name) ? {} : null)),
        getParameter: vi.fn((name: number) => bindings.get(name) ?? null),
        createTexture: vi.fn(() => trialTexture),
        createFramebuffer: vi.fn(() => trialFramebuffer),
        bindTexture: vi.fn((_target: number, texture: unknown) => bindings.set(GL.TEXTURE_BINDING_2D, texture)),
        texStorage2D: vi.fn(),
        bindFramebuffer: vi.fn((target: number, framebuffer: unknown) => {
            if (target !== GL.READ_FRAMEBUFFER) bindings.set(GL.DRAW_FRAMEBUFFER_BINDING, framebuffer);
            if (target !== GL.DRAW_FRAMEBUFFER) bindings.set(GL.READ_FRAMEBUFFER_BINDING, framebuffer);
        }),
        framebufferTexture2D: vi.fn(),
        checkFramebufferStatus: vi.fn(() => status),
        deleteFramebuffer: vi.fn(),
        deleteTexture: vi.fn(),
    };
    return { gl, bindings, sceneTarget, readTarget, sceneTexture, trialTexture, trialFramebuffer };
}

/** What the chain asks of a renderer, recorded: its targets, clears, draws and the switches it holds for the after-output draw. */
function renderer(webgl = context().gl) {
    const draws: { root: THREE.Object3D; layers: number; background: unknown; autoClear: boolean; shadows: boolean }[] = [];
    const gl = {
        getContext: () => webgl,
        autoClear: true,
        shadowMap: { autoUpdate: true },
        getPixelRatio: () => 1,
        getSize: (target: THREE.Vector2) => target.set(640, 360),
        setRenderTarget: vi.fn(),
        clearDepth: vi.fn(),
        draws,
        render: vi.fn((root: THREE.Object3D, camera: THREE.Camera) => {
            draws.push({ root, layers: camera.layers.mask, background: (root as THREE.Scene).background, autoClear: gl.autoClear, shadows: gl.shadowMap.autoUpdate });
        }),
    };
    return gl;
}

type FakeRenderer = ReturnType<typeof renderer>;

interface ComposerLike {
    passes: Pass[];
}

/** Build the chain, catching its composer and its GTAO pass as they set themselves up. */
async function build(options: Partial<StagePostOptions> = {}, gl: FakeRenderer = renderer()) {
    const gtao = vi.spyOn(GTAOPass.prototype, 'updateGtaoMaterial');
    const addPass = vi.spyOn(EffectComposer.prototype, 'addPass');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    // The renderer's context draws into half-float targets (`context()`), so the chain is built.
    const post = (await createStagePost(gl as unknown as THREE.WebGLRenderer, scene, camera, { numbers: NUMBERS, hiddenFromAo: () => [], ...options }))!;
    const pass = gtao.mock.contexts[0] as unknown as GTAOPass & { _overrideVisibility(): void; _restoreVisibility(): void };
    const composer = addPass.mock.contexts[0] as unknown as ComposerLike;
    gtao.mockRestore();
    addPass.mockRestore();
    return { post, scene, camera, gl, composer, gtao: pass };
}

describe('createStagePost', () => {
    afterEach(() => vi.restoreAllMocks());

    it('runs the scene, GTAO, bloom and the output at the numbers it is given', async () => {
        const { post, composer, gtao } = await build();
        const [scene, ao, bloom, output, ...rest] = composer.passes;
        expect(scene).toBeInstanceOf(RenderPass);
        expect(ao).toBe(gtao);
        expect(bloom).toBeInstanceOf(UnrealBloomPass);
        expect(output).toBeInstanceOf(OutputPass);
        expect(rest).toEqual([]);
        expect(gtao.blendIntensity).toBe(NUMBERS.ambientOcclusion.blend);
        const glow = bloom as UnrealBloomPass;
        expect([glow.strength, glow.radius, glow.threshold]).toEqual([0.3, 0.4, 0.9]);
        post.setEffects({ ambientOcclusion: false, bloom: true });
        expect([gtao.enabled, glow.enabled]).toEqual([false, true]);
        post.dispose();
    });

    it('hands the bloom a safe texel: its high pass is the prefilter\'s, capped at the view\'s number, on three\'s own uniforms', async () => {
        const { post, composer } = await build();
        const glow = composer.passes[2] as UnrealBloomPass;
        const highPass = glow.materialHighPassFilter;
        expect(highPass.fragmentShader).toBe(BLOOM_HIGH_PASS_FRAGMENT);
        expect(highPass.fragmentShader).toContain('texel.rgb = pmdBloomSafe(texel.rgb);');
        expect(highPass.uniforms[BLOOM_MAX_UNIFORM].value).toBe(NUMBERS.bloom.maxLuminance);
        // The pass writes its input and threshold into these every frame: the shader still reads them by name.
        expect(highPass.uniforms).toBe(glow.highPassUniforms);
        for (const name of BLOOM_HIGH_PASS_UNIFORMS) {
            expect(highPass.uniforms[name], name).toBeDefined();
            // And they are three's own names still: a bump that renames one fails here, not as a black bloom.
            expect(LuminosityHighPassShader.uniforms, name).toHaveProperty(name);
        }
        expect(highPass.uniforms['luminosityThreshold'].value).toBe(NUMBERS.bloom.threshold);
        // The vertex shader stays three's, and it hands over the one varying the fragment reads.
        expect(highPass.vertexShader).toBe(LuminosityHighPassShader.vertexShader);
        expect(highPass.vertexShader).toContain('vUv = uv;');
        post.dispose();
    });

    it('hides what the view names from the AO normal pass only, and leaves what the scene hid hidden', async () => {
        const card = new THREE.Mesh();
        const box = new THREE.Mesh();
        const hiddenAlready = new THREE.Mesh();
        hiddenAlready.visible = false;
        const { post, scene, gtao } = await build({ hiddenFromAo: () => [card, hiddenAlready] });
        scene.add(card, box, hiddenAlready);
        gtao._overrideVisibility();
        expect([card.visible, box.visible, hiddenAlready.visible]).toEqual([false, true, false]);
        gtao._restoreVisibility();
        expect([card.visible, box.visible, hiddenAlready.visible]).toEqual([true, true, false]);
        post.dispose();
    });

    it('runs the view\'s own pass first after the scene\'s, set up before each frame and freed with the chain', async () => {
        const pass = new Pass();
        const beforeRender = vi.fn();
        const dispose = vi.fn();
        const { post, composer } = await build({ afterScene: () => Promise.resolve({ pass, beforeRender, dispose }) });
        expect(composer.passes[1]).toBe(pass);
        const draw = vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => undefined);
        post.render(0.016);
        post.render(0.016);
        expect(beforeRender).toHaveBeenCalledTimes(2);
        expect(draw).toHaveBeenCalledTimes(2);
        post.dispose();
        expect(dispose).toHaveBeenCalledOnce();
    });

    it('with nothing kept out, draws the composer alone: no second draw, no depth written back', async () => {
        const { post, gl } = await build();
        vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => undefined);
        post.render(0.016);
        expect(gl.render).not.toHaveBeenCalled();
        expect(gl.clearDepth).not.toHaveBeenCalled();
        post.dispose();
    });

    it('keeps the layers it is given out of the chain, then draws them over its output as a straight render does', async () => {
        const blob = new THREE.Mesh();
        const ring = new THREE.Mesh();
        const piece = new THREE.Mesh();
        // A hover ring hangs under the piece it rings.
        piece.add(ring);
        const off = new THREE.Mesh();
        off.visible = false;
        const light = new THREE.DirectionalLight();
        const { post, scene, camera, gl } = await build({ afterOutput: () => [blob, ring, off] });
        scene.add(blob, piece, off, light);
        scene.background = new THREE.Color(0x0a0c14);
        camera.layers.set(0);
        const seenByChain: boolean[][] = [];
        vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => {
            seenByChain.push([blob.visible, ring.visible, piece.visible, off.visible]);
        });
        const quad = vi.spyOn(FullScreenQuad.prototype, 'render');
        post.render(0.016);

        // The chain drew the piece without its ring or the blob; the hidden one stays hidden.
        expect(seenByChain).toEqual([[false, false, true, false]]);
        expect([blob.visible, ring.visible, piece.visible, off.visible]).toEqual([true, true, true, false]);
        // The depth and backdrop written back first, onto the canvas, then one draw of the scene.
        expect(gl.setRenderTarget).toHaveBeenLastCalledWith(null);
        expect(gl.clearDepth).toHaveBeenCalledOnce();
        expect(quad).toHaveBeenCalledOnce();
        const restore = (quad.mock.contexts[0] as unknown as { material: THREE.ShaderMaterial }).material;
        expect(restore.uniforms['uPaint'].value).toBe(1);
        // The backdrop is painted as a straight render clears it: its own sRGB, never through the curve.
        expect((restore.uniforms['uBackdrop'].value as THREE.Color).getHex(THREE.LinearSRGBColorSpace)).toBe(0x0a0c14);
        const scenes = gl.draws.filter(draw => draw.root === scene);
        expect(scenes).toHaveLength(1);
        // Through a camera that sees only the after layer, with no clear, no shadow map and no background (it would clear).
        expect(scenes[0]).toMatchObject({ layers: (1 << STAGE_POST_AFTER_LAYER) >>> 0, background: null, autoClear: false, shadows: false });
        // Everything put back.
        expect(camera.layers.mask).toBe(1);
        expect(scene.background).toBeInstanceOf(THREE.Color);
        expect([gl.autoClear, gl.shadowMap.autoUpdate]).toEqual([true, true]);
        for (const node of [blob, ring, piece, off, light]) expect(node.layers.isEnabled(STAGE_POST_AFTER_LAYER)).toBe(false);
        post.dispose();
    });

    it('puts the layers, their children and the lights on the after layer for that draw alone', async () => {
        const blob = new THREE.Mesh();
        const child = new THREE.Mesh();
        blob.add(child);
        const piece = new THREE.Mesh();
        const light = new THREE.PointLight();
        const { post, scene, gl } = await build({ afterOutput: () => [blob] });
        scene.add(blob, piece, light);
        vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => undefined);
        const onLayer: boolean[] = [];
        gl.render.mockImplementation((root: THREE.Object3D) => {
            if (root === scene) onLayer.push(...[blob, child, light, piece].map(node => node.layers.isEnabled(STAGE_POST_AFTER_LAYER)));
        });
        post.render(0.016);
        expect(onLayer).toEqual([true, true, true, false]);
        post.dispose();
    });

    it('reads the depth of the buffer the scene drew into, whichever of the two the composer handed it', async () => {
        // Held before the chain is built: the chain wraps the pass's own draw.
        const held = vi.spyOn(RenderPass.prototype, 'render').mockImplementation(() => undefined);
        const { post, composer, scene } = await build({ afterOutput: () => [] });
        scene.background = new THREE.Color(0x000000);
        const quad = vi.spyOn(FullScreenQuad.prototype, 'render');
        const scenePass = composer.passes[0] as RenderPass;
        const second = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
        vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => {
            scenePass.render(null as unknown as THREE.WebGLRenderer, null as unknown as THREE.WebGLRenderTarget, second, 0.016, false);
        });
        post.render(0.016);
        const restore = (quad.mock.contexts[0] as unknown as { material: THREE.ShaderMaterial }).material;
        expect(restore.uniforms['tDepth'].value).toBe(second.depthTexture);
        expect(held).toHaveBeenCalledOnce();
        second.dispose();
        post.dispose();
    });

    it('paints no backdrop over a scene without a color background, and frees its passes and targets', async () => {
        const { post, scene } = await build({ afterOutput: () => [] });
        scene.background = null;
        vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => undefined);
        const quad = vi.spyOn(FullScreenQuad.prototype, 'render');
        post.render(0.016);
        // No layer and no background: nothing to draw after the output.
        expect(quad).not.toHaveBeenCalled();
        const targets = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
        const materials = vi.spyOn(THREE.ShaderMaterial.prototype, 'dispose');
        post.dispose();
        expect(targets.mock.calls.length).toBeGreaterThanOrEqual(3);
        expect(materials).toHaveBeenCalled();
    });
});

/**
 * The chain's own gate (iOS audit A4): asked of the view's context before
 * the half-float target is built. An older iPhone's GPU may not draw into
 * one at all, and three would build the target anyway and draw black.
 */
describe('halfFloatColorBuffers', () => {
    afterEach(() => vi.restoreAllMocks());

    const ask = (gl: unknown) => halfFloatColorBuffers(gl as WebGL2RenderingContext);

    it('says yes to a complete RGBA16F framebuffer, with either extension', () => {
        for (const extension of ['EXT_color_buffer_float', 'EXT_color_buffer_half_float']) {
            const { gl, trialTexture } = context([extension]);
            expect(ask(gl), extension).toBe(true);
            expect(gl.texStorage2D).toHaveBeenCalledWith(GL.TEXTURE_2D, 1, GL.RGBA16F, 1, 1);
            expect(gl.framebufferTexture2D).toHaveBeenCalledWith(GL.FRAMEBUFFER, GL.COLOR_ATTACHMENT0, GL.TEXTURE_2D, trialTexture, 0);
        }
    });

    it('says no, building nothing, to a GPU with neither extension', () => {
        const { gl } = context([]);
        expect(ask(gl)).toBe(false);
        expect(gl.createTexture).not.toHaveBeenCalled();
        expect(gl.createFramebuffer).not.toHaveBeenCalled();
    });

    it('says no to a framebuffer the driver calls incomplete, whatever it advertised', () => {
        expect(ask(context(['EXT_color_buffer_float'], GL.FRAMEBUFFER_INCOMPLETE_ATTACHMENT).gl)).toBe(false);
    });

    it('leaves the context as it found it: both framebuffers and the texture bound back, the trial objects deleted', () => {
        for (const status of [GL.FRAMEBUFFER_COMPLETE, GL.FRAMEBUFFER_INCOMPLETE_ATTACHMENT]) {
            const { gl, bindings, sceneTarget, readTarget, sceneTexture, trialTexture, trialFramebuffer } = context(['EXT_color_buffer_float'], status);
            ask(gl);
            expect(bindings.get(GL.DRAW_FRAMEBUFFER_BINDING)).toBe(sceneTarget);
            expect(bindings.get(GL.READ_FRAMEBUFFER_BINDING)).toBe(readTarget);
            expect(bindings.get(GL.TEXTURE_BINDING_2D)).toBe(sceneTexture);
            expect(gl.deleteFramebuffer).toHaveBeenCalledWith(trialFramebuffer);
            expect(gl.deleteTexture).toHaveBeenCalledWith(trialTexture);
        }
    });

    it('says no to WebGL1, a lost context and a context that throws, and binds back even then', () => {
        const { RGBA16F: _rgba16f, ...webgl1 } = context().gl;
        expect(ask(webgl1)).toBe(false);

        const lost = context().gl;
        lost.isContextLost.mockReturnValue(true);
        expect(ask(lost)).toBe(false);
        expect(lost.createTexture).not.toHaveBeenCalled();

        const throwing = context();
        throwing.gl.texStorage2D.mockImplementation(() => {
            throw new Error('INVALID_OPERATION');
        });
        expect(ask(throwing.gl)).toBe(false);
        expect(throwing.bindings.get(GL.DRAW_FRAMEBUFFER_BINDING)).toBe(throwing.sceneTarget);
        expect(throwing.gl.deleteTexture).toHaveBeenCalledWith(throwing.trialTexture);
    });

    it('is asked first by createStagePost: no half-float targets is a null chain, with no addon loaded and nothing built', async () => {
        const addPass = vi.spyOn(EffectComposer.prototype, 'addPass');
        const afterScene = vi.fn();
        const post = await createStagePost(renderer(context([]).gl) as unknown as THREE.WebGLRenderer, new THREE.Scene(), new THREE.PerspectiveCamera(), {
            numbers: NUMBERS,
            hiddenFromAo: () => [],
            afterScene,
        });
        expect(post).toBeNull();
        expect(addPass).not.toHaveBeenCalled();
        // The view's own pass (the camp's mist, with its own addon) is never asked for either.
        expect(afterScene).not.toHaveBeenCalled();
    });
});
