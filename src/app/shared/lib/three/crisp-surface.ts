import * as THREE from 'three';

import { patchProgram } from './card-lighting';

/**
 * Sampling a repeated pixel-art SURFACE (a room's floor, its walls) seen at
 * a grazing angle, without blurring the texels the 2D look depends on.
 *
 * three.js gives no anisotropy to a map whose `magFilter` is Nearest, and
 * a Nearest map with no mipmaps shimmers and moirés as the floor runs away
 * from the camera. So the surface's map is LINEAR, mipmapped and
 * anisotropic (`crispSurfaceTexture`), and its program samples it at a
 * position snapped to the texel's centre wherever a texel covers more than
 * a pixel, easing across a seam over one pixel only (`crispTexelPosition`,
 * the cards' rule, in `card-lighting.ts`). Magnified, each texel is its own
 * colour, square-edged, as the 2D room draws it; minified (a texel smaller
 * than a pixel, along either axis on its own) it is the hardware's
 * trilinear and anisotropic filter, on the TRUE derivatives
 * (`textureGrad`), so the snap never fools the mip choice.
 */
const CRISP_SURFACE_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
    vec2 surfaceSize = vec2(textureSize(map, 0));
    vec2 surfacePx = vMapUv * surfaceSize;
    vec2 surfaceSeam = floor(surfacePx + 0.5);
    vec2 surfaceAt = surfaceSeam + clamp((surfacePx - surfaceSeam) / clamp(fwidth(surfacePx), vec2(1e-5), vec2(1.0)), -0.5, 0.5);
    vec4 sampledDiffuseColor = textureGrad(map, surfaceAt / surfaceSize, dFdx(vMapUv), dFdy(vMapUv));
    diffuseColor *= sampledDiffuseColor;
#endif
`;

const CRISP_SURFACE_KEY = 'pmd-crisp-surface';

/** The filters a crisp surface's map is uploaded with, and its anisotropy (1 = off). */
export function crispSurfaceTexture(texture: THREE.Texture, anisotropy: number): THREE.Texture {
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.max(1, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 1));
    texture.needsUpdate = true;
    return texture;
}

/**
 * Give a surface's material the crisp sampler in place of three's
 * `map_fragment`, keeping any `onBeforeCompile` it already has and its
 * program key. Idempotent. Its map wants `crispSurfaceTexture`'s filters.
 */
export function crispSurfaceSampling<M extends THREE.MeshLambertMaterial | THREE.MeshBasicMaterial>(material: M): M {
    patchProgram(material, CRISP_SURFACE_KEY, shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', CRISP_SURFACE_FRAGMENT);
    });
    return material;
}

/** Is this material sampled as a crisp surface (`crispSurfaceSampling`)? */
export function isCrispSurface(material: THREE.Material): boolean {
    return material.userData[CRISP_SURFACE_KEY] === true;
}

/**
 * A floor or rug PICTURE lying on a crisp surface (a decal: cut out by its
 * alpha, not repeated), sampled by the surface's own rule. Its map is
 * uploaded PREMULTIPLIED (`crispDecalTexture`), so a mip level averages a
 * cut-out texel as nothing rather than as its black, and the program divides
 * the alpha back out before the cut, so a minified edge keeps its own colour
 * instead of darkening. Magnified, every texel is its own colour exactly, as
 * the surface's are.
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

/** A crisp surface's filters (`crispSurfaceTexture`) for a cut-out picture, uploaded premultiplied. */
export function crispDecalTexture(texture: THREE.Texture, anisotropy: number): THREE.Texture {
    texture.premultiplyAlpha = true;
    return crispSurfaceTexture(texture, anisotropy);
}

/**
 * Give a floor picture's material the crisp surface sampler, for a map made
 * by `crispDecalTexture`: the floor's sampling, its cut by alpha kept.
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
