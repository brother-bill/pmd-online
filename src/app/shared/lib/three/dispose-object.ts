import type * as THREE from 'three';

/**
 * Take an object out of its scene and free the GPU side of it and of
 * everything under it: each mesh's geometry and material(s). Textures are
 * NOT disposed — the 3D views share them through `PmdAssetTextures` and
 * `PmdSpriteSheets`, which own their lifetime.
 */
export function disposeObject(object: THREE.Object3D): void {
    object.removeFromParent();
    object.traverse(child => {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const material of materials) material.dispose();
    });
}
