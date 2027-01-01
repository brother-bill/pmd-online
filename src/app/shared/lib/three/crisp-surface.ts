import * as THREE from 'three';

import { patchProgram } from './card-lighting';

/**
 * The filters a crisp picture is uploaded with, and its anisotropy (1 = off).
 * three.js gives no anisotropy to a map whose `magFilter` is Nearest, and a
 * Nearest map with no mipmaps shimmers and moirés as the ground runs away
 * from the camera. So the map is LINEAR, mipmapped and anisotropic, and its
 * program (`CRISP_DECAL_FRAGMENT`) samples it at a position snapped to the
 * texel's centre wherever a texel covers more than a pixel, easing across a
 * seam over one pixel only (`crispTexelPosition`, the cards' rule, in
 * `card-lighting.ts`). Magnified, each texel is its own colour, square-edged,
 * as the 2D view draws it; minified it is the hardware's trilinear and
 * anisotropic filter, on the TRUE derivatives (`textureGrad`), so the snap
 * never fools the mip choice.
 */
function crispSurfaceTexture(texture: THREE.Texture, anisotropy: number): THREE.Texture {
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.max(1, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 1));
    texture.needsUpdate = true;
    return texture;
}

/**
 * A floor or rug PICTURE lying on the ground (a decal: cut out by its
 * alpha, not repeated). Its map is
 * uploaded PREMULTIPLIED (`crispDecalTexture`), so a mip level averages a
 * cut-out texel as nothing rather than as its black, and the program divides
 * the alpha back out before the cut, so a minified edge keeps its own colour
 * instead of darkening. Magnified, every texel is its own colour exactly.
 */
const CRISP_DECAL_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
    vec2 decalSize = vec2(textureSize(map, 0));
    vec2 decalPx = vMapUv * decalSize;
    vec2 decalSeam = floor(decalPx + 0.5);
    vec2 decalAt = decalSeam + clamp((decalPx - decalSeam) / clamp(fwidth(decalPx), vec2(1e-5), vec2(1.0)), -0.5, 0.5);
    vec4 sampledDiffuseColor = textureGrad(map, decalAt / decalSize, dFdx(vMapUv), dFdy(vMapUv));
    sampledDiffuseColor.rgb /= max(sampledDiffuseColor.a, 1e-5);
    diffuseColor *= sampledDiffuseColor;
#endif
`;

const CRISP_DECAL_KEY = 'pmd-crisp-decal';

/** The crisp filters (`crispSurfaceTexture`) for a cut-out picture, uploaded premultiplied. */
export function crispDecalTexture(texture: THREE.Texture, anisotropy: number): THREE.Texture {
    texture.premultiplyAlpha = true;
    return crispSurfaceTexture(texture, anisotropy);
}

/**
 * Give a floor picture's material the crisp sampler in place of three's
 * `map_fragment`, for a map made by `crispDecalTexture`, its cut by alpha kept.
 * Idempotent; keeps any `onBeforeCompile` it already has.
 */
export function crispDecalSampling<M extends THREE.MeshLambertMaterial | THREE.MeshBasicMaterial>(material: M): M {
    patchProgram(material, CRISP_DECAL_KEY, shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', CRISP_DECAL_FRAGMENT);
    });
    return material;
}

/** Is this material sampled as a crisp decal (`crispDecalSampling`)? */
export function isCrispDecal(material: THREE.Material): boolean {
    return material.userData[CRISP_DECAL_KEY] === true;
}
