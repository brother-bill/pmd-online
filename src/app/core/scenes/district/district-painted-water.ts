import type Phaser from 'phaser';
import type { AssetService } from '../../services/asset.service';
import type { MapRect } from './district-map';
import type { MountedAnimLayer } from './district-anim-layer';
import type { PixelBuffer, WaterMaskSpec } from './district-water-mask';
import { extractWaterMask } from './district-water-mask';
import { waterShimmerFrame } from './district-water-shimmer';
import { DISTRICT_DEPTHS, addPaintingFrame } from './district-plumbing';
import { BALANCE } from '../../../shared/config/balance.config';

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
            const { w, h } = mask.bounds;
            const canvas = scene.textures.createCanvas(key, w * BALANCE.districtWaterShimmerFrames, h);
            if (!canvas) return null;
            const context = canvas.getContext();
            for (let frame = 0; frame < BALANCE.districtWaterShimmerFrames; frame++) {
                const image = context.createImageData(w, h);
                image.data.set(waterShimmerFrame(pixels, mask, spec.surface, frame));
                context.putImageData(image, frame * w, 0);
                canvas.add(frame, 0, frame * w, 0, w, h);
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
