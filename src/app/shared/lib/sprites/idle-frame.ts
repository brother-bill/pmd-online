import { getPMDSpriteInfo } from '../pokemon-data';
import { browserSpotPortraitRaster } from '../portraits/spot-portrait';
import type { SpotPortraitRaster } from '../portraits/spot-portrait';

/**
 * A species' idle sprite as a still picture the DOM can show: the first
 * frame of `Idle`, facing down, cut to the pixels it draws (a frame is mostly
 * clear, which at a corner mark's size is most of the mark).
 *
 * Two requests a species, the `Idle` atlas and its frame table, and never
 * the sprite manifest, which is 50 to 250 KB (Pikachu's is 248 KB). Only the
 * exclusive-mark PREVIEW reads it (option B, 2026-12-22).
 */

interface AtlasTable {
    readonly frames: Readonly<Record<string, { readonly frame: { x: number; y: number; w: number; h: number } }>>;
}

const FIRST_FRAME = 'Idle-Anim_000_000.png';

export interface Pixels {
    readonly pixels: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
}

/** `box` of `image`, cut down to its opaque pixels; null when it draws nothing. */
export function cutToOpaque(image: Pixels, box: { x: number; y: number; w: number; h: number }) {
    let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
    for (let y = box.y; y < box.y + box.h; y++) {
        for (let x = box.x; x < box.x + box.w; x++) {
            if (image.pixels[(y * image.width + x) * 4 + 3] === 0) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    if (right < 0) return null;
    const width = right - left + 1;
    const height = bottom - top + 1;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        const from = ((top + y) * image.width + left) * 4;
        pixels.set(image.pixels.subarray(from, from + width * 4), y * width * 4);
    }
    return { pixels, width, height };
}

/** The picture's object URL (the caller owns it), or null for a species with no sprites and on any failure. */
export async function idleFrameUrl(
    species: string,
    resolveUrl: (path: string) => string,
    raster: SpotPortraitRaster = browserSpotPortraitRaster,
): Promise<string | null> {
    const info = getPMDSpriteInfo(species);
    if (!info.hasSprite) return null;
    const base = `sprites/${info.spriteId}/0000/Idle-Anim`;
    try {
        const [table, image] = await Promise.all([
            fetch(resolveUrl(`${base}.json`)).then(response => response.json() as Promise<AtlasTable>),
            raster.read(resolveUrl(`${base}.png`)),
        ]);
        const cut = cutToOpaque(image, table.frames[FIRST_FRAME].frame);
        return cut && (await raster.write(cut));
    } catch {
        return null;
    }
}
