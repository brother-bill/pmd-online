import * as THREE from 'three';

/** A renderer as read here; a headless spec's may carry no `properties`. */
export interface SharedObjectUser {
    readonly properties?: { get(object: unknown): unknown };
}

/** What a renderer keeps on a material: empty until it has drawn it. */
interface Drawn {
    readonly uniforms?: { readonly dfgLUT?: { readonly value: THREE.Texture | null } };
}

/**
 * Let a 3D view that is closing be collected. Call it FIRST in the view's
 * `dispose()`, while its scene still holds its materials.
 *
 * three.js shares two objects between every renderer in the page: the
 * geometry of `THREE.Sprite` and the lighting table standard materials read
 * (`DFG_LUT`, r185), which it does not export: a drawn material has it.
 * Each renderer leaves a `dispose` listener on both, nothing ever disposes
 * them, and so they kept every closed view whole: its renderer, its canvas
 * and, through the canvas's listeners, its scene. A trip home left about
 * 6 MiB of the camp's geometry behind every time (Sentry PMD-ONLINE-HA;
 * `e2e/perf/town-home-memory.spec.ts`).
 *
 * Disposing them drops those listeners and the GPU copies, no more: a view
 * still up uploads its own again on its next frame (80 bytes and 1 KiB).
 */
export function releaseSharedThreeObjects(renderer: SharedObjectUser, scene: THREE.Object3D): void {
    new THREE.Sprite().geometry.dispose();
    scene.traverse(object => {
        const { material } = object as { material?: THREE.MeshStandardMaterial };
        if (material?.isMeshStandardMaterial) (renderer.properties?.get(material) as Drawn | undefined)?.uniforms?.dfgLUT?.value?.dispose();
    });
}
