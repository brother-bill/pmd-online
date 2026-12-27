import type * as THREE from 'three';

/** The billboard's unlit line as the shared shader writes it: decoded for a view whose output encodes sRGB. */
export const LAKE_SPRITE_LINEAR_LINE = 'vec3 col = sRGBTransferEOTF(vec4(c.rgb * uTint + uRim * open, 1.0)).rgb;';
/** …and the lake's: the sprite's display colours, written out as they are (the lake encodes nothing, doc 44 §5.3). */
const LAKE_SPRITE_DISPLAY_LINE = 'vec3 col = c.rgb * uTint + uRim * open;';

/**
 * A billboard in the lake's pipeline: pixels in, pixels out (doc 44 §5.3).
 * The shared billboard decodes an unlit sprite's colours to linear and lets
 * the output encode them back (#1534); the lake's output is linear with no
 * encode, so since 2026-11-18 every sprite here was drawn decoded, darker
 * and more saturated than its art, its tint taking effect to the power 2.2.
 * The lake's own billboards draw the line without the decode. Returns false
 * when the shader has no such line to replace (the spec fails on that).
 */
export function lakeBillboardLook(mesh: THREE.Mesh): boolean {
    const material = mesh.material as THREE.ShaderMaterial;
    if (!material.fragmentShader?.includes(LAKE_SPRITE_LINEAR_LINE)) return false;
    material.fragmentShader = material.fragmentShader.replace(LAKE_SPRITE_LINEAR_LINE, LAKE_SPRITE_DISPLAY_LINE);
    material.needsUpdate = true;
    return true;
}
