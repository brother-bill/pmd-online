import type { TerrainId } from '../../../../shared/config/terrain-registry';
import { decodeCampHeightfield, type CampHeightfield, type GrayImage } from './camp-heightfield';

/**
 * Where a camp's heightmap is served from: `public/maps/heightmaps/<camp>.png`,
 * the app's own origin (it ships with the build, beside the map JSON),
 * relative to the document's base like every `maps/` read.
 */
export function campHeightmapUrl(terrain: TerrainId): string {
    return `maps/heightmaps/${terrain}.png`;
}

/**
 * An RGBA image's red channel as the heightmap's bytes. The PNG is greyscale,
 * so red, green and blue are one value; red is the one read.
 */
export function grayFromRgba(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): GrayImage {
    if (rgba.length !== w * h * 4) throw new Error(`RGBA ${w}×${h} needs ${w * h * 4} bytes, got ${rgba.length}`);
    const data = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
    return { w, h, data };
}

/**
 * Fetch a camp's heightmap and decode it (`decodeCampHeightfield`). The
 * bitmap is decoded with no colour-space conversion and no premultiply, so a
 * texel's byte is the byte the authoring script wrote. Rejects on a failed
 * fetch or a PNG the browser cannot read; the view takes that as a failed
 * mount, the lost context's way back to 2D.
 */
export async function loadCampHeightfield(url: string): Promise<CampHeightfield> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`heightmap ${url}: HTTP ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    try {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('heightmap: no 2D context to decode it');
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        return decodeCampHeightfield(grayFromRgba(pixels, bitmap.width, bitmap.height));
    } finally {
        bitmap.close();
    }
}
