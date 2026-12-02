import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_MIST } from '../../config/camp-3d-atmosphere.config';
import { CAMP_3D_WATER } from '../../config/camp-3d-water.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { FIRE_COLOURS } from './camp-3d-flame';
import { createCampPost, type CampMist } from './camp-3d-post';

/**
 * The camp's post chain (ticket #3338): GTAO and bloom at the slice's
 * values, and an AO normal pass that never sees a cut-out card. Built on a
 * renderer with no GPU: the passes' own set-up needs none.
 */

/** A WebGL2 context that draws into half-float targets: the chain's first question (`halfFloatColorBuffers`). */
function halfFloatContext() {
    const COMPLETE = 0x8cd5;
    return {
        RGBA16F: 0x881a,
        FRAMEBUFFER_COMPLETE: COMPLETE,
        isContextLost: () => false,
        getExtension: () => ({}),
        getParameter: () => null,
        createTexture: () => ({}),
        createFramebuffer: () => ({}),
        bindTexture: () => undefined,
        texStorage2D: () => undefined,
        bindFramebuffer: () => undefined,
        framebufferTexture2D: () => undefined,
        checkFramebufferStatus: () => COMPLETE,
        deleteFramebuffer: () => undefined,
        deleteTexture: () => undefined,
    };
}

function renderer(): THREE.WebGLRenderer {
    const gl = halfFloatContext();
    return {
        getContext: () => gl,
        getPixelRatio: () => 1,
        getSize: (target: THREE.Vector2) => target.set(640, 360),
    } as unknown as THREE.WebGLRenderer;
}

/** A look the test can change: its haze and its mist's density now. */
function mistState(mistDensity = 0.03): { -readonly [K in keyof CampMist]: CampMist[K] } {
    return { haze: new THREE.Color(0.8, 0.5, 0.2), mistDensity };
}

/** The composer's passes, in order, by what each one is. */
interface ComposerLike {
    passes: (THREE.EventDispatcher & { enabled: boolean; uniforms?: Record<string, THREE.IUniform>; render: (...args: unknown[]) => void })[];
    renderTarget1: THREE.WebGLRenderTarget;
    renderTarget2: THREE.WebGLRenderTarget;
}

interface GtaoHooks {
    enabled: boolean;
    blendIntensity: number;
    _overrideVisibility(): void;
    _restoreVisibility(): void;
}

/** Build the chain, catching its GTAO and bloom passes as they set themselves up. */
async function build(hidden: THREE.Object3D[] = [], mist = mistState()) {
    const gtao = vi.spyOn(GTAOPass.prototype, 'updateGtaoMaterial');
    const bloom = vi.spyOn(UnrealBloomPass.prototype, 'setSize');
    const addPass = vi.spyOn(EffectComposer.prototype, 'addPass');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const post = (await createCampPost(renderer(), scene, camera, () => hidden, mist, 0.4))!;
    const passes = { gtao: gtao.mock.contexts[0] as unknown as GtaoHooks, bloom: bloom.mock.contexts[0] as UnrealBloomPass };
    const composer = addPass.mock.contexts[0] as unknown as ComposerLike;
    vi.restoreAllMocks();
    return { post, scene, camera, mist, composer, ...passes };
}

describe('createCampPost', () => {
    it('sets GTAO and bloom at the slice\'s values', async () => {
        const { post, gtao, bloom } = await build();
        expect(gtao.blendIntensity).toBe(CAMP_3D.post.ambientOcclusion.blend);
        expect([bloom.strength, bloom.radius, bloom.threshold]).toEqual([0.42, 0.55, 0.92]);
        post.dispose();
    });

    it('caps what one texel hands the bloom over every highlight the camp and the room draw on purpose, a few thresholds up', async () => {
        const { maxLuminance, threshold } = CAMP_3D.post.bloom;
        const times = Object.values(CAMP_3D.look.times);
        const sun = Math.max(...times.map(row => row.sunIntensity));
        const fill = Math.max(...times.map(row => row.hemiIntensity));
        const { sunPath } = CAMP_3D_WATER;
        const { glow } = CAMP_3D.look.sky;
        const bright = {
            // The water's own color (under 1) plus the sun path, broad and sharp, of the key over 3 (`camp-3d-water.ts`).
            glitter: 1 + (sun / 3) * (sunPath.broad + sunPath.sharp),
            // The horizon (under 1) plus both lobes of the glow round the sun (`camp-3d-sky-glsl.ts`).
            sky: 1 + glow.soft + glow.sharp,
            // A white Lambert surface facing the key, under the whole fill.
            surface: (sun + fill) / Math.PI,
            ember: Math.max(...FIRE_COLOURS.ember) * FIRE_COLOURS.emberGain,
            flame: Math.max(...FIRE_COLOURS.root) * FIRE_COLOURS.flameGain,
            // The room's white wall in its key, under its whole fill (`HOME_3D.lighting`).
            room: Math.max(...[HOME_3D.lighting.indoor, HOME_3D.lighting.outdoor].map(row => (row.keyIntensity + row.fillIntensity) / Math.PI)),
        };
        expect(Math.max(...Object.values(bright))).toBeCloseTo(2.46, 1);
        for (const [name, value] of Object.entries(bright)) expect(value, name).toBeLessThan(maxLuminance);
        expect(maxLuminance / threshold).toBeGreaterThan(2);
        expect(maxLuminance / threshold).toBeLessThan(6);
        expect(HOME_3D.post.bloom.maxLuminance).toBe(maxLuminance);
        const { post, bloom } = await build();
        expect(bloom.materialHighPassFilter.uniforms['pmdBloomMax'].value).toBe(maxLuminance);
        post.dispose();
    });

    it('switches AO and bloom on and off by setting', async () => {
        const { post, gtao, bloom } = await build();
        post.setEffects({ ambientOcclusion: false, bloom: true });
        expect([gtao.enabled, bloom.enabled]).toEqual([false, true]);
        post.setEffects({ ambientOcclusion: true, bloom: false });
        expect([gtao.enabled, bloom.enabled]).toEqual([true, false]);
        post.dispose();
    });

    it('hides cut-out cards from the AO normal pass only, and shows them again after', async () => {
        const card = new THREE.Mesh();
        const box = new THREE.Mesh();
        const hiddenAlready = new THREE.Mesh();
        hiddenAlready.visible = false;
        const { post, scene, gtao } = await build([card, hiddenAlready]);
        scene.add(card, box, hiddenAlready);
        gtao._overrideVisibility();
        expect([card.visible, box.visible, hiddenAlready.visible]).toEqual([false, true, false]);
        gtao._restoreVisibility();
        // A card the scene had hidden stays hidden.
        expect([card.visible, box.visible, hiddenAlready.visible]).toEqual([true, true, false]);
        post.dispose();
    });

    it('runs the height mist first after the scene, while the scene\'s depth is the buffer it reads', async () => {
        const { post, composer, gtao } = await build();
        const [scenePass, mist, ao] = composer.passes;
        expect(scenePass).toBeInstanceOf(RenderPass);
        expect(mist).toBeInstanceOf(ShaderPass);
        expect(ao).toBe(gtao);
        // Both of the composer's buffers carry a depth texture of their own.
        expect(composer.renderTarget1.depthTexture).toBeInstanceOf(THREE.DepthTexture);
        expect(composer.renderTarget2.depthTexture).toBeInstanceOf(THREE.DepthTexture);
        expect(composer.renderTarget2.depthTexture).not.toBe(composer.renderTarget1.depthTexture);
        expect(mist.uniforms!['uFalloff'].value).toBe(CAMP_3D_MIST.falloff);
        expect(mist.uniforms!['uMax'].value).toBe(CAMP_3D_MIST.maxOpacity);
        expect(mist.uniforms!['uStart'].value).toBe(CAMP_3D_MIST.start);
        post.dispose();
    });

    it('takes the look\'s haze, density and the water\'s height each frame, and turns off at no density', async () => {
        const { post, composer, mist: state, camera } = await build();
        const mist = composer.passes[1];
        const draw = vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => undefined);
        post.render(0.016);
        const u = mist.uniforms!;
        expect(mist.enabled).toBe(true);
        expect(u['uDensity'].value).toBe(0.03);
        expect(u['uFloor'].value).toBe(0.4);
        expect((u['uColour'].value as THREE.Color).equals(state.haze)).toBe(true);
        state.haze.setRGB(0.1, 0.2, 0.6);
        state.mistDensity = 0;
        post.render(0.016);
        expect((u['uColour'].value as THREE.Color).equals(state.haze)).toBe(true);
        expect(mist.enabled).toBe(false);
        expect(draw).toHaveBeenCalledTimes(2);
        draw.mockRestore();

        // The pass reads the depth of the buffer the scene drew into, from the camera as it stood.
        camera.position.set(2, 9, 14);
        camera.updateMatrixWorld();
        const read = composer.renderTarget2;
        // The pass's own draw is its full-screen quad's: held, with a stand-in renderer it only binds a target on.
        const fsQuad = (mist as unknown as { _fsQuad: { render: (r: unknown) => void } })._fsQuad;
        const quadDraw = vi.spyOn(fsQuad, 'render').mockImplementation(() => undefined);
        mist.render({ setRenderTarget: () => undefined, clear: () => undefined }, composer.renderTarget1, read, 0.016, false);
        expect(u['tDepth'].value).toBe(read.depthTexture);
        expect((u['uCam'].value as THREE.Vector3).toArray()).toEqual([2, 9, 14]);
        expect((u['uViewInv'].value as THREE.Matrix4).equals(camera.matrixWorld)).toBe(true);
        expect((u['uProjInv'].value as THREE.Matrix4).equals(camera.projectionMatrixInverse)).toBe(true);
        expect(quadDraw).toHaveBeenCalledTimes(1);
        quadDraw.mockRestore();
        post.dispose();
    });

    it('frees its passes and targets', async () => {
        const { post } = await build();
        const targets = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
        post.dispose();
        // The composer's two buffers, the given target, and the passes' own.
        expect(targets.mock.calls.length).toBeGreaterThanOrEqual(3);
        targets.mockRestore();
    });
});
