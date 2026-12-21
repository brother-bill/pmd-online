import { InjectionToken } from '@angular/core';

/** RGBA pixels, `w` by `h`, row-major. */
export interface StripPixels {
    readonly data: Uint8ClampedArray;
    readonly w: number;
    readonly h: number;
}

/**
 * How the emote preview reads a sprite sheet's pixels and turns painted
 * pixels back into a CSS background (a Spinda's own spots). A seam so the
 * service's specs run without a real canvas; the default is the browser's.
 */
export interface EmoteStripRaster {
    /**
     * The top-left `w` by `h` px of the image at `url` (row 0 of an Anim
     * sheet), clipped to the image. Rejects when it does not load or decode.
     */
    read(url: string, w: number, h: number): Promise<StripPixels>;
    /** The pixels as a PNG object URL; the caller frees it with `revoke`. */
    encode(pixels: StripPixels): Promise<string>;
    revoke(url: string): void;
}

/**
 * The browser's raster: `fetch` (the CDN answers CORS, so the pixels are
 * readable), `createImageBitmap`, a 2D canvas and `toBlob`.
 */
export const canvasStripRaster: EmoteStripRaster = {
    async read(url, w, h) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`sprite sheet ${res.status}: ${url}`);
        const bitmap = await createImageBitmap(await res.blob());
        try {
            const cw = Math.min(w, bitmap.width);
            const ch = Math.min(h, bitmap.height);
            if (cw <= 0 || ch <= 0) throw new Error(`empty sprite sheet: ${url}`);
            const canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) throw new Error('no 2d canvas');
            ctx.drawImage(bitmap, 0, 0, cw, ch, 0, 0, cw, ch);
            return { data: ctx.getImageData(0, 0, cw, ch).data, w: cw, h: ch };
        } finally {
            bitmap.close();
        }
    },
    async encode(pixels) {
        const canvas = document.createElement('canvas');
        canvas.width = pixels.w;
        canvas.height = pixels.h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d canvas');
        ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.w, pixels.h), 0, 0);
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('canvas.toBlob gave nothing');
        return URL.createObjectURL(blob);
    },
    revoke(url) {
        URL.revokeObjectURL(url);
    },
};

export const EMOTE_STRIP_RASTER = new InjectionToken<EmoteStripRaster>('EMOTE_STRIP_RASTER', {
    providedIn: 'root',
    factory: () => canvasStripRaster,
});
