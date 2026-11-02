import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { createCampPost } from './camp-3d-post';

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

interface GtaoHooks {
    enabled: boolean;
    blendIntensity: number;
    _overrideVisibility(): void;
    _restoreVisibility(): void;
}

/** Build the chain, catching its GTAO and bloom passes as they set themselves up. */
async function build(hidden: THREE.Object3D[] = []) {
    const gtao = vi.spyOn(GTAOPass.prototype, 'updateGtaoMaterial');
    const bloom = vi.spyOn(UnrealBloomPass.prototype, 'setSize');
    const scene = new THREE.Scene();
    const post = await createCampPost(renderer(), scene, new THREE.PerspectiveCamera(), () => hidden);
    const passes = { gtao: gtao.mock.contexts[0] as unknown as GtaoHooks, bloom: bloom.mock.contexts[0] as UnrealBloomPass };
    vi.restoreAllMocks();
    return { post, scene, ...passes };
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

    it('frees its passes and targets', async () => {
        const { post } = await build();
        const targets = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
        post.dispose();
        // The composer's two buffers, the given target, and the passes' own.
        expect(targets.mock.calls.length).toBeGreaterThanOrEqual(3);
        targets.mockRestore();
    });
});
