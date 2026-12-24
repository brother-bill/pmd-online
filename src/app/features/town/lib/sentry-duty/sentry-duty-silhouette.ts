import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { speciesFormVariant } from '../../../../shared/lib/sprites/sprite-variant';
import { loadSpriteStill, type FrameRect, type SpriteStillOptions } from '../../../dungeon/lib/dungeon-player/sprite-still';

/**
 * Sentry Duty's visitor silhouette (doc 87 §5.2): the shape of the
 * species' in-game SpriteCollab sprite, standing and facing the player,
 * filled with one flat ink.
 *
 * It is the SPRITE and not the portrait: a portrait is an opaque square,
 * so blacking it out drew a black box (owner, 2026-12-19). The sprite
 * sheet's background is transparent, so only the body takes the ink.
 *
 * The fill is PAINTED, not filtered. The frame is drawn onto a canvas, the
 * ink laid over it with `source-in`, the result cropped to the body and
 * handed back as a PNG data URL. So the picture the dialog shows holds
 * nothing but the ink: dragging it, "open image in new tab", saving it or
 * reading its `src` shows a black shape, never the sprite in color, and the
 * URL names neither the species nor its dex number. (A CSS `filter` over
 * the real sprite would leave the colored sheet one drag away, which is
 * how the portrait gave the answer away.)
 *
 * The coat is the base one: a visitor is a species at the gate, nobody's
 * Pokémon. The form is the species' own (`speciesFormVariant`): a
 * Wormadam-Sandy or a Meowstic-F is its own shape, not its base form's.
 *
 * Best-effort, like every portrait: any miss (a species with no sprite, a
 * failed fetch, a sheet the browser will not let a canvas read) is `null`,
 * and the dialog draws its blank shape.
 */

/** The ink the shape is filled with; the dialog's CSS sets its opacity. */
export const SENTRY_SILHOUETTE_INK = '#000000';

/** The canvas surface the painter needs; a spec hands in a fake one. */
export interface SilhouetteCanvas {
    width: number;
    height: number;
    getContext(kind: '2d'): SilhouetteContext | null;
    toDataURL(type: string): string;
}

/** The slice of `CanvasRenderingContext2D` the painter uses. */
export interface SilhouetteContext {
    globalCompositeOperation: string;
    fillStyle: string;
    drawImage(image: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
    fillRect(x: number, y: number, w: number, h: number): void;
    getImageData(x: number, y: number, w: number, h: number): { readonly data: ArrayLike<number> };
}

export interface SilhouetteOptions extends SpriteStillOptions {
    /** Seam for specs; the default loads the atlas as a CORS image a canvas may read back. */
    readonly loadImage?: (url: string) => Promise<unknown>;
    /** Seam for specs; the default is a `<canvas>` element. */
    readonly createCanvas?: (width: number, height: number) => SilhouetteCanvas;
}

/**
 * The visitor's silhouette as a PNG data URL, or `null` for the blank
 * shape. The frame is the first of the still's row: the body at rest.
 */
export async function loadSentrySilhouette(options: SilhouetteOptions, species: string): Promise<string | null> {
    if (!getPMDSpriteInfo(species).hasSprite) return null;
    const form = speciesFormVariant(species);
    const still = await loadSpriteStill(options, species, form ? { form } : undefined);
    const frame = still?.frames[0];
    if (!still || !frame) return null;
    try {
        const image = await (options.loadImage ?? loadCorsImage)(still.url);
        return paintSilhouette(image, frame, options.createCanvas ?? createDomCanvas);
    } catch {
        return null;
    }
}

/**
 * One frame of an atlas as a flat-ink shape cropped to the body, as a PNG
 * data URL; `null` when the frame is empty or the canvas cannot be read.
 */
export function paintSilhouette(
    image: unknown,
    frame: FrameRect,
    createCanvas: (width: number, height: number) => SilhouetteCanvas,
): string | null {
    if (frame.w <= 0 || frame.h <= 0) return null;
    try {
        const sheet = createCanvas(frame.w, frame.h);
        const ink = sheet.getContext('2d');
        if (!ink) return null;
        ink.drawImage(image, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
        // Keep the body's alpha, replace every color with the ink.
        ink.globalCompositeOperation = 'source-in';
        ink.fillStyle = SENTRY_SILHOUETTE_INK;
        ink.fillRect(0, 0, frame.w, frame.h);
        // Throws on a canvas the browser has marked unreadable: caught below.
        const bounds = opaqueBounds(ink.getImageData(0, 0, frame.w, frame.h).data, frame.w, frame.h);
        if (!bounds) return null;
        const out = createCanvas(bounds.w, bounds.h);
        const crop = out.getContext('2d');
        if (!crop) return null;
        crop.drawImage(sheet, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
        return out.toDataURL('image/png');
    } catch {
        return null;
    }
}

/**
 * The smallest rect holding every pixel with any alpha, from RGBA bytes
 * `width` by `height`; `null` when every pixel is clear. A SpriteCollab
 * frame leaves room around the body, and the crop is what lets the shape
 * fill the gate's box.
 */
export function opaqueBounds(rgba: ArrayLike<number>, width: number, height: number): FrameRect | null {
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (rgba[(y * width + x) * 4 + 3] === 0) continue;
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
        }
    }
    if (right < 0) return null;
    return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** The atlas, loaded so a canvas may read it back (the CDN answers CORS; the dev build is same-origin). */
function loadCorsImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`silhouette atlas failed: ${url}`));
        image.src = url;
    });
}

function createDomCanvas(width: number, height: number): SilhouetteCanvas {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as SilhouetteCanvas;
}
