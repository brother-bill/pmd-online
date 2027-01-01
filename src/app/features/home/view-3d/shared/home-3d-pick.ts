import * as THREE from 'three';

import { home3dBoxPixels } from './home-3d-box';

/** A client-px box: the canvas's `getBoundingClientRect()`. */
export interface Home3dViewRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/**
 * A texture's alpha, one byte a texel in picture rows top first — read once
 * per texture (`home3dBoxPixels`, the box atlas's own reader) and kept while
 * the texture lives. Null when it cannot be read (no 2D canvas, a tainted
 * image): that piece is then hit on its bounds.
 */
interface AlphaMask {
    readonly width: number;
    readonly height: number;
    readonly alpha: Uint8Array;
}

const ALPHA_MASKS = new WeakMap<THREE.Texture, AlphaMask | null>();

function alphaMask(texture: THREE.Texture): AlphaMask | null {
    if (ALPHA_MASKS.has(texture)) return ALPHA_MASKS.get(texture) ?? null;
    let mask: AlphaMask | null = null;
    try {
        const pixels = home3dBoxPixels(texture);
        const alpha = new Uint8Array(pixels.width * pixels.height);
        for (let i = 0; i < alpha.length; i++) alpha[i] = pixels.data[i * 4 + 3];
        mask = { width: pixels.width, height: pixels.height, alpha };
    } catch {
        mask = null;
    }
    ALPHA_MASKS.set(texture, mask);
    return mask;
}

const scratchUv = new THREE.Vector2();

/**
 * Is the piece's picture drawn where `hit` landed? The ALPHA is sampled at
 * the hit's uv against the material's own `alphaTest`, the cut the GPU
 * makes — so a click through a see-through texel (between a chair's legs,
 * round a plant's leaves) misses, as the eye says it should. A piece with
 * no picture (its tint, while art failed) or an unreadable one is solid
 * over its card or box bounds.
 */
export function home3dOpaqueAt(hit: THREE.Intersection): boolean {
    const material = (hit.object as THREE.Mesh).material;
    if (!material || Array.isArray(material) || !hit.uv) return true;
    const map = (material as THREE.MeshBasicMaterial).map;
    if (!map) return true;
    const mask = alphaMask(map);
    if (!mask || mask.width <= 0 || mask.height <= 0) return true;
    if (map.matrixAutoUpdate) map.updateMatrix();
    const uv = scratchUv.copy(hit.uv).applyMatrix3(map.matrix);
    // v runs up the picture; the mask's rows run down it.
    const x = Math.min(mask.width - 1, Math.max(0, Math.floor(uv.x * mask.width)));
    const y = Math.min(mask.height - 1, Math.max(0, Math.floor((1 - uv.y) * mask.height)));
    // The GPU's cut is the texel's alpha times the opacity against
    // `alphaTest`; a faint flower's piece scales both.
    return (mask.alpha[y * mask.width + x] / 255) * material.opacity >= material.alphaTest;
}
