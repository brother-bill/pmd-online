import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { releaseSharedThreeObjects } from './shared-three-objects';

/**
 * three.js r185 keeps two objects for the whole page, and every renderer
 * leaves a `dispose` listener on them: what kept each closed 3D view in
 * memory (Sentry PMD-ONLINE-HA).
 */
describe('releaseSharedThreeObjects', () => {
    it('drops the listener a renderer left on every sprite\'s one geometry', () => {
        // The assumption itself: were a sprite to get its own geometry, the call would do nothing.
        expect(new THREE.Sprite().geometry).toBe(new THREE.Sprite().geometry);
        const onDispose = vi.fn();
        new THREE.Sprite().geometry.addEventListener('dispose', onDispose);
        releaseSharedThreeObjects({}, new THREE.Scene());
        expect(onDispose).toHaveBeenCalledOnce();
        new THREE.Sprite().geometry.removeEventListener('dispose', onDispose);
    });

    it('finds the lighting table on a drawn standard material, and lets go of it', () => {
        const table = new THREE.DataTexture();
        const onDispose = vi.fn();
        table.addEventListener('dispose', onDispose);
        const lit = new THREE.MeshStandardMaterial();
        const scene = new THREE.Scene().add(
            new THREE.Group(),
            new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()),
            // Never drawn yet, then the drawn one.
            new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()),
            new THREE.Mesh(new THREE.BufferGeometry(), lit),
        );
        const properties = { get: (object: unknown) => (object === lit ? { uniforms: { dfgLUT: { value: table } } } : {}) };
        releaseSharedThreeObjects({ properties }, scene);
        expect(onDispose).toHaveBeenCalledOnce();
    });
});
