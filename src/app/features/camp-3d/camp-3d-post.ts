import * as THREE from 'three';

import { CAMP_3D } from '../../shared/config/camp-3d.config';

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
 */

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
): Promise<CampPost> {
    const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/GTAOPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'),
        import('three/addons/postprocessing/OutputPass.js'),
    ]);
    const { post } = CAMP_3D;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: post.msaaSamples });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));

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
        render: deltaSeconds => composer.render(deltaSeconds),
        dispose: () => {
            gtao.dispose();
            bloom.dispose();
            output.dispose();
            composer.dispose();
            target.dispose();
        },
    };
}
