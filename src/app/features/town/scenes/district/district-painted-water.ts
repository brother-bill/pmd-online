import type Phaser from 'phaser';
import type { AssetService } from '../../../../core/services/asset.service';
import type { MapRect } from './district-map';
import type { MountedAnimLayer } from './district-anim-layer';
import type { PixelBuffer, WaterMaskSpec } from './district-water-mask';
import { extractWaterMask } from './district-water-mask';
import { waterShimmerFrame } from './district-water-shimmer';
import { DISTRICT_DEPTHS } from './district-plumbing';
import { addPaintingFrame } from './district-painting-frame';
import { BALANCE } from '../../../../shared/config/balance.config';

/** Water derived from the painting: glints change brightness, never position. */
export interface PaintedWaterSpec {
    textureKey: string;
    imageUrl: string;
    mask: WaterMaskSpec;
    /** The flat surface colour beneath the painting's brighter glints. */
    surface: readonly [number, number, number];
    above: readonly MapRect[];
}

export interface PaintedWaterOptions {
    fps: number;
    /**
     * The painting's pixels, when the caller already has them — a backdrop
     * painted at runtime (`paintPlaceholderBeach`) has no URL to re-read.
     * Absent, they are fetched from `spec.imageUrl`.
     */
    pixels?: PixelBuffer;
    reducedMotion?: boolean;
    depth?: number;
    aboveDepth?: number;
}

/**
 * Transparent texel columns between two frames of the shimmer strip.
 *
 * The strip lays its frames side by side, and a frame's quad does not always
 * stop exactly on its last texel: at a zoom × render scale that is not whole
 * (1366 px wide is 2.13 device px per world px) the device pixel past the
 * sprite's right edge is still drawn, and it samples the NEXT frame's first
 * column. On the square that is world x 47, which is river from row 1 to 197,
 * so a cyan line stood at x 271, the strip's right edge, from the top of the
 * map down to the Kecleon stall. It was there on eleven frames of twelve and
 * gone on the last one (nothing to its right), so it blinked once every 2 s
 * shimmer cycle (owner 2026-10-13). Measured in the e2e build at 1366×768.
 *
 * The overshoot is under one texel: the renderer moves a quad by less than
 * one device pixel, and at the square's zoom 3 a texel is never smaller than
 * a device pixel. Two columns leave room for float error, and what a stray
 * sample finds there is transparent, which is what lies outside the sprite.
 */
export const WATER_STRIP_GUTTER_PX = 2;

/** The packed strip: one RGBA buffer, and where each frame sits in it. */
export interface WaterStrip {
    width: number;
    height: number;
    data: Uint8ClampedArray;
    frames: MapRect[];
}

/** Lay `w`×`h` RGBA frames out left to right, a transparent gutter between each pair. */
export function packWaterStrip(frames: readonly Uint8ClampedArray[], w: number, h: number): WaterStrip {
    const pitch = w + WATER_STRIP_GUTTER_PX;
    const width = Math.max(0, frames.length * pitch - WATER_STRIP_GUTTER_PX);
    const data = new Uint8ClampedArray(width * h * 4);
    const rects = frames.map((pixels, index) => {
        const x = index * pitch;
        for (let row = 0; row < h; row++) {
            data.set(pixels.subarray(row * w * 4, (row + 1) * w * 4), (row * width + x) * 4);
        }
        return { x, y: 0, w, h };
    });
    return { width, height: h, data, frames: rects };
}

/** Re-read with CORS: Phaser's original image can taint a pixel-read canvas. */
async function readPaintingPixels(url: string): Promise<PixelBuffer | null> {
    try {
        const response = await fetch(url, { mode: 'cors' });
        if (!response.ok) return null;
        const bitmap = await createImageBitmap(await response.blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) {
            bitmap.close();
            return null;
        }
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        return context.getImageData(0, 0, canvas.width, canvas.height);
    } catch {
        return null;
    }
}

/**
 * Bake the shoreline mask into a small cached atlas, once per game. A regular
 * sprite then needs no per-frame canvas uploads or full-screen bitmap-mask
 * render passes. Unreadable art and reduced motion leave the painting intact.
 */
export async function mountPaintedWater(
    scene: Phaser.Scene,
    assets: AssetService,
    mapKey: string,
    spec: PaintedWaterSpec,
    opts: PaintedWaterOptions,
): Promise<MountedAnimLayer | null> {
    if (opts.reducedMotion || !scene.textures.exists(spec.textureKey)) return null;
    const painting = scene.textures.get(spec.textureKey);
    const key = `district:${mapKey}:water-shimmer`;
    let texture = scene.textures.exists(key) ? scene.textures.get(key) : null;
    if (!texture) {
        const pixels = opts.pixels ?? (await readPaintingPixels(assets.getAssetUrl(spec.imageUrl)));
        if (!pixels || !scene.scene.isActive()) return null;
        const mask = extractWaterMask(pixels, spec.mask);
        if (!mask.bounds) return null;
        // Another visit may have completed the same fetch first.
        texture = scene.textures.exists(key) ? scene.textures.get(key) : null;
        if (!texture) {
            const frames = Array.from({ length: BALANCE.districtWaterShimmerFrames }, (_, frame) =>
                waterShimmerFrame(pixels, mask, spec.surface, frame));
            const strip = packWaterStrip(frames, mask.bounds.w, mask.bounds.h);
            const canvas = scene.textures.createCanvas(key, strip.width, strip.height);
            if (!canvas) return null;
            const context = canvas.getContext();
            const image = context.createImageData(strip.width, strip.height);
            image.data.set(strip.data);
            context.putImageData(image, 0, 0);
            for (const [frame, rect] of strip.frames.entries()) {
                canvas.add(frame, 0, rect.x, rect.y, rect.w, rect.h);
            }
            canvas.refresh();
            (canvas.customData as { waterBounds: MapRect }).waterBounds = mask.bounds;
            texture = canvas;
        }
    }
    if (!scene.scene.isActive()) return null;
    const bounds = (texture.customData as { waterBounds: MapRect }).waterBounds;
    const water = scene.add.sprite(bounds.x, bounds.y, key, 0)
        .setOrigin(0, 0)
        .setDepth(opts.depth ?? DISTRICT_DEPTHS.animLayer)
        .setName(`${mapKey}:water`);
    const animation = `${key}@${opts.fps}`;
    if (!scene.anims.exists(animation)) {
        scene.anims.create({
            key: animation,
            frames: scene.anims.generateFrameNumbers(key, {
                start: 0, end: BALANCE.districtWaterShimmerFrames - 1,
            }),
            frameRate: opts.fps,
            repeat: -1,
        });
    }
    water.play(animation);

    const above = spec.above.map((rect, index) => {
        const name = `${key}-above-${index}`;
        // The bridge is cut out of the painting the square is also drawn
        // from, so the cut must leave `firstFrame` on the whole painting —
        // see `addPaintingFrame`.
        addPaintingFrame(painting, name, rect);
        return scene.add
            .image(rect.x, rect.y, spec.textureKey, name)
            .setOrigin(0, 0)
            .setDepth(opts.aboveDepth ?? DISTRICT_DEPTHS.patch)
            .setName(`${mapKey}:water-above-${index}`);
    });

    return {
        sprite: water,
        destroy: () => {
            water.destroy();
            for (const image of above) image.destroy();
        },
    };
}
