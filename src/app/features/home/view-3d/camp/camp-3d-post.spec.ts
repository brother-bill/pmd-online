import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_MIST } from '../../config/camp-3d-atmosphere.config';
import { createCampPost, type CampMist } from './camp-3d-post';

/**
 * The camp's post chain (ticket #3338): GTAO and bloom at the slice's
 * values, and an AO normal pass that never sees a cut-out card. Built on a
 * renderer with no GPU: the passes' own set-up needs none.
 */

function renderer(): THREE.WebGLRenderer {
    return {
        getPixelRatio: () => 1,
        getSize: (target: THREE.Vector2) => target.set(640, 360),
    } as unknown as THREE.WebGLRenderer;
}

/** A mist the test can change: the look's haze, its density now, the water's height. */
function mistState(density = 0.03): { -readonly [K in keyof CampMist]: CampMist[K] } {
    return { colour: new THREE.Color(0.8, 0.5, 0.2), density, floorY: 0.4 };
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
    const post = await createCampPost(renderer(), scene, camera, () => hidden, mist);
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
        expect((u['uColour'].value as THREE.Color).equals(state.colour)).toBe(true);
        state.colour.setRGB(0.1, 0.2, 0.6);
        state.density = 0;
        post.render(0.016);
        expect((u['uColour'].value as THREE.Color).equals(state.colour)).toBe(true);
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
