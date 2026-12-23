import { Injectable } from '@angular/core';

/** A rectangle in one frame's own pixels. */
export interface FrameBox { x: number; y: number; w: number; h: number }

/** A sprite sheet a DOM preview draws: the picture, and where its frames are painted. */
export interface SheetImage {
    readonly image: HTMLImageElement;
    /**
     * The box that holds every painted pixel of the first `frames` frames of
     * the first `rows` rows, in frame pixels. The whole frame when the
     * pixels cannot be read (a sheet served without CORS).
     */
    bounds(frameW: number, frameH: number, frames: number, rows?: number): FrameBox;
}

/**
 * Loads a sheet for a DOM preview (the Wares' emotes and wardrobe). A
 * preview must know two things a CSS background never tells: whether the art
 * really failed, and how far it is drawn, so a hop or a wide mark can be fit
 * to its box instead of cut by it (owner, 2026-12-21: "Flinch, Bounce, they
 * are clipping off the screen").
 */
@Injectable({ providedIn: 'root' })
export class SheetImageService {
    private readonly sheets = new Map<string, Promise<SheetImage | null>>();

    /** The sheet, or null when it does not load. A miss is not kept: the next preview asks again. */
    load(url: string): Promise<SheetImage | null> {
        let pending = this.sheets.get(url);
        if (!pending) {
            pending = this.fetch(url, true)
                .then(image => image ?? this.fetch(url, false))
                .then(image => (image ? { image, bounds: (...frame) => paintedBox(image, ...frame) } : null));
            this.sheets.set(url, pending);
            void pending.then(sheet => {
                if (!sheet) this.sheets.delete(url);
            });
        }
        return pending;
    }

    private fetch(url: string, readable: boolean): Promise<HTMLImageElement | null> {
        return new Promise(resolve => {
            const image = new Image();
            if (readable) image.crossOrigin = 'anonymous';
            image.onload = () => resolve(image);
            image.onerror = () => resolve(null);
            image.src = url;
        });
    }
}

function paintedBox(image: HTMLImageElement, frameW: number, frameH: number, frames: number, rows = 1): FrameBox {
    const whole = { x: 0, y: 0, w: frameW, h: frameH };
    const width = Math.min(frameW * frames, image.naturalWidth);
    const height = Math.min(frameH * rows, image.naturalHeight);
    if (width <= 0 || height <= 0) return whole;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return whole;
        context.drawImage(image, 0, 0);
        return paintedBoxOf(context.getImageData(0, 0, width, height), frameW, frameH) ?? whole;
    } catch {
        return whole;
    }
}

/** The union of every frame's painted pixels, in frame coordinates; null for an empty sheet. */
export function paintedBoxOf(
    pixels: { data: ArrayLike<number>; width: number; height: number },
    frameW: number,
    frameH: number,
): FrameBox | null {
    let left = frameW, top = frameH, right = -1, bottom = -1;
    for (let y = 0; y < pixels.height; y++) {
        for (let x = 0; x < pixels.width; x++) {
            if (pixels.data[(y * pixels.width + x) * 4 + 3] === 0) continue;
            const fx = x % frameW, fy = y % frameH;
            if (fx < left) left = fx;
            if (fx > right) right = fx;
            if (fy < top) top = fy;
            if (fy > bottom) bottom = fy;
        }
    }
    return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}
