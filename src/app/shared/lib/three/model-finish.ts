import * as THREE from 'three';

import { materialTextures, modelMaterials } from './model-parts';
import { STAGE_MODEL_MATERIAL, type StageModelMaterial } from './stage-look';

/**
 * What `PmdModelLibrary` does to every file it parses, in one lazy chunk:
 * smooth, matte and the color grades.
 */
export { gradeModel, materialGradeFor } from './material-grade';

/**
 * The owner's rule for every model (2026-11-02, the Tripo pilot): it
 * renders SMOOTH. Each texture is linearly filtered and mipmapped and each
 * material normal shaded, whatever the file's samplers or flags say, so a
 * nearest-filtered export can never come out pixelated.
 */
export function smoothModel(root: THREE.Object3D): void {
    for (const material of modelMaterials(root)) {
        if ('flatShading' in material && material.flatShading) {
            material.flatShading = false;
            material.needsUpdate = true;
        }
        for (const texture of materialTextures(material)) {
            const { isCompressedTexture: compressed, mipmaps } = texture as THREE.CompressedTexture;
            texture.magFilter = THREE.LinearFilter;
            // A KTX2 texture brings its own mipmaps, and WebGL cannot make any for one.
            texture.minFilter = compressed && mipmaps!.length < 2 ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
            texture.generateMipmaps = !compressed;
            texture.needsUpdate = true;
        }
    }
}

/**
 * The stage's one material rule for a model (#4819, doc 79 §8): every
 * metal-rough material under `root` is clamped to `rule`, by default
 * `STAGE_MODEL_MATERIAL` (metalness 0, roughness 1, matte as the room's
 * shell, the camp's ground and the cards are). A metalness map goes once
 * the factor is 0, and a roughness map goes under a floor, since it could
 * only lower the factor; a map no slot holds any more is freed. The color,
 * its map, the normal map and the emissive are the file's.
 */
export function matteModel(root: THREE.Object3D, rule: StageModelMaterial = STAGE_MODEL_MATERIAL): void {
    const materials = modelMaterials(root);
    const dropped = new Set<THREE.Texture>();
    for (const material of materials) {
        const standard = material as THREE.MeshStandardMaterial;
        if (!standard.isMeshStandardMaterial) continue;
        standard.metalness = Math.min(standard.metalness, rule.maxMetalness);
        standard.roughness = Math.max(standard.roughness, rule.minRoughness);
        // A map toggles a define: the program has to be built again without it.
        if (standard.metalnessMap && rule.maxMetalness <= 0) {
            dropped.add(standard.metalnessMap);
            standard.metalnessMap = null;
            standard.needsUpdate = true;
        }
        if (standard.roughnessMap && rule.minRoughness > 0) {
            dropped.add(standard.roughnessMap);
            standard.roughnessMap = null;
            standard.needsUpdate = true;
        }
    }
    if (!dropped.size) return;
    // glTF packs metalness and roughness in one texture, which other materials of the file may share.
    for (const material of materials) for (const texture of materialTextures(material)) dropped.delete(texture);
    for (const texture of dropped) texture.dispose();
}
