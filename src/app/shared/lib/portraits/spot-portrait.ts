import { PORTRAIT_SIZE, paintSpotPortrait, spindaCoat } from '../sprites/spinda-spots/spinda-spots';
import type { SpindaCoat } from '../sprites/spinda-spots/spinda-spots';

/**
 * A spotted Spinda's static portrait (doc 94 §8): the stock SpriteCollab
 * face, its spots erased and the Spinda's own painted from its seed by the
 * same pure painter its sprite uses (`paintSpotPortrait`), handed back as an
 * object URL an `<img>` can show.
 *
 * Pure but for the raster (`SpotPortraitRaster`): reading a picture's pixels
 * and writing pixels back out as a URL need a canvas, which jsdom has not,
 * so a spec hands in its own.
 *
 * **Revoke policy: a painted URL is never revoked.** It is cached per
 * portrait loader (the root `PortraitLoaderService`, so for the page's life)
 * and per subject key, and every `<img>` that was handed it may still show
 * it: a row re-created by an `@for`, or a signal read again, sets the same
 * string as its `src`, and a revoked one is a broken image. The loader keeps
 * its stock blob URLs the same way. The cost is bounded by the Spinda the
 * player meets in one session, one 40×40 PNG each (about 2 KB), for each
 * coat it is drawn in.
 */

/** One picture's pixels: RGBA, row by row. */
export interface SpotPortraitPixels {
    readonly pixels: Uint8ClampedArray<ArrayBuffer>;
    readonly width: number;
    readonly height: number;
}

/** The canvas half of a painted portrait. Either call throws on failure. */
export interface SpotPortraitRaster {
    /** The pixels of the picture at `url` (the stock portrait). */
    read(url: string): Promise<SpotPortraitPixels>;
    /** A decoded object URL for `image`, as a PNG. */
    write(image: SpotPortraitPixels): Promise<string>;
}

/** What the painter needs beyond the seed: the face the portrait shows and the coat it is drawn in. */
export interface SpotPortraitArt {
    /** The stock portrait's URL (`buildImageUrl`). */
    readonly stockUrl: string;
    /** The trait the portrait shows (`Normal`, or `Happy^` for SpriteCollab's mirror). */
    readonly emotion: string;
    readonly coat: SpindaCoat;
}

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function canvasOf(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

function contextOf(canvas: OffscreenCanvas | HTMLCanvasElement): Canvas2D {
    const context = canvas.getContext('2d', { willReadFrequently: true }) as Canvas2D | null;
    if (!context) throw new Error('spot portrait: no 2D context');
    return context;
}

/**
 * The browser's raster: `fetch` and `createImageBitmap` to read (a blob URL
 * from the loader's cache, or the CDN's own, which answers CORS), an
 * `OffscreenCanvas` where there is one and a detached `<canvas>` otherwise,
 * and the written URL decoded before it is handed back, as the stock one is.
 */
export const browserSpotPortraitRaster: SpotPortraitRaster = {
    async read(url) {
        const response = await fetch(url, { cache: 'force-cache', mode: 'cors' });
        if (!response.ok) throw new Error(`spot portrait: ${response.status} for ${url}`);
        const bitmap = await createImageBitmap(await response.blob());
        try {
            const { width, height } = bitmap;
            const context = contextOf(canvasOf(width, height));
            context.drawImage(bitmap, 0, 0);
            return { pixels: context.getImageData(0, 0, width, height).data, width, height };
        } finally {
            bitmap.close();
        }
    },
    async write({ pixels, width, height }) {
        const canvas = canvasOf(width, height);
        contextOf(canvas).putImageData(new ImageData(pixels, width, height), 0, 0);
        const blob = canvas instanceof HTMLCanvasElement
            ? await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
            : await canvas.convertToBlob({ type: 'image/png' });
        if (!blob) throw new Error('spot portrait: the canvas wrote no PNG');
        const url = URL.createObjectURL(blob);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
        } catch {
            // A decode that fails is no reason to drop the URL: the <img> decodes it itself.
        }
        return url;
    },
};

/**
 * The coat a picked portrait variant is drawn in: its path's second part is
 * the shiny flag ('0002/0001' is form 2's shiny, also spelled '0002_0001'),
 * and its first part is the look's altcolor form when it is the one the
 * subject's look asked for. A shiny with no recolor on the CDN picks the
 * plain face, so its spots are painted in the plain ramps it shows.
 */
export function spotPortraitCoat(variantPath: string, look: string | null): SpindaCoat {
    const [form, coat] = variantPath.split(/[/_]/);
    return spindaCoat(coat === '0001', look !== null && form === look);
}

/** Painted portraits per loader (`SpeciesPortraitSource`), then per subject key: null is "the stock face". */
const painted = new WeakMap<object, Map<string, Promise<string | null>>>();

/**
 * A spotted Spinda's portrait URL: painted once per loader and subject key,
 * the same promise for every ask (so two rows of one Spinda paint once).
 * Null when the portrait has nothing to paint (an emotion with no face row:
 * the stock face is the answer, and stays it). A read or write that fails
 * is the stock portrait too, but is not kept, so a later ask paints again.
 */
export function paintedSpotPortraitUrl(
    owner: object,
    key: string,
    seed: number,
    art: SpotPortraitArt,
    raster: SpotPortraitRaster,
): Promise<string | null> {
    let cache = painted.get(owner);
    if (!cache) {
        cache = new Map();
        painted.set(owner, cache);
    }
    const cached = cache.get(key);
    if (cached) return cached;
    const paint = paintSpotPortraitUrl(seed, art, raster).catch(() => {
        cache.delete(key);
        return null;
    });
    cache.set(key, paint);
    return paint;
}

/**
 * One painted portrait's URL, uncached: null when there is nothing to paint,
 * and a throw when a read or write fails. The CALLER owns the URL and revokes
 * it (the sprite viewer, which paints a seed's every emotion and drops them
 * at the next seed). Everything else asks `paintedSpotPortraitUrl`.
 */
export async function paintSpotPortraitUrl(seed: number, art: SpotPortraitArt, raster: SpotPortraitRaster): Promise<string | null> {
    const image = await raster.read(art.stockUrl);
    if (image.width !== PORTRAIT_SIZE || image.height !== PORTRAIT_SIZE) {
        throw new Error(`spot portrait: ${image.width}×${image.height}, not ${PORTRAIT_SIZE}×${PORTRAIT_SIZE}`);
    }
    const pixels = new Uint8ClampedArray(image.pixels);
    const stats = paintSpotPortrait(pixels, image.width, art.emotion, seed, art.coat);
    if (stats.erased === 0 && stats.painted === 0) return null;
    return raster.write({ pixels, width: image.width, height: image.height });
}
