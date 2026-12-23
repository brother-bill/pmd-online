import type * as THREE from 'three';

/** Every material under `root`, once. */
export function modelMaterials(root: THREE.Object3D): Set<THREE.Material> {
    const materials = new Set<THREE.Material>();
    root.traverse(child => {
        const mesh = child as Partial<THREE.Mesh>;
        const own = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const material of own) materials.add(material);
    });
    return materials;
}

/** Every texture `material` holds, whatever its slot. */
export function materialTextures(material: THREE.Material): THREE.Texture[] {
    return Object.values(material).filter(value => (value as Partial<THREE.Texture> | null)?.isTexture) as THREE.Texture[];
}
