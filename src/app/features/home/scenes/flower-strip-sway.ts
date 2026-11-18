import Phaser from 'phaser';
import type { PlantMotion } from '../../../shared/lib/motion/plant-sway';
import {
    bakeFlowerStripSway,
    flowerStripSwayFrameName,
    flowerStripSwayKey,
    flowerSwayShift,
} from '../lib/flower-strip-sway';

/**
 * The 2D garden's sway driver: one per plot scene (`lib/flower-strip-sway.ts`
 * is the motion and the bake).
 *
 * `texture` bakes a stage strip's sway sheet the first time a bed of that
 * species is drawn, onto a canvas texture beside the strip, and keeps it for
 * the session (a redraw after an editor commit finds it). `add` hands it one
 * bed's two images, base and petals, which then take the same frame each
 * tick. A bed leaves the driver when its base image is destroyed, which is
 * every redraw, so the driver never holds a piece the room no longer shows.
 *
 * If the pixels cannot be read (no 2D canvas, a tainted image), `texture`
 * answers null and the bed draws from its strip, still, as before.
 */
export class FlowerStripSway {
    private readonly rows = new Set<Row>();
    private readonly failed = new Set<string>();

    constructor(
        private readonly scene: Phaser.Scene,
        /** Read every tick, so a Settings change applies at once. */
        private readonly reducedMotion: () => boolean,
    ) {}

    /** The sway texture for a loaded strip, baked on first ask; null when it cannot be. */
    texture(stripKey: string): string | null {
        const key = flowerStripSwayKey(stripKey);
        const { textures } = this.scene;
        if (textures.exists(key)) return key;
        if (this.failed.has(stripKey) || !textures.exists(stripKey)) return null;
        try {
            const frame = textures.get(stripKey).get();
            const image = frame.source.image as HTMLImageElement | HTMLCanvasElement;
            const read = document.createElement('canvas');
            read.width = frame.cutWidth;
            read.height = frame.cutHeight;
            const ctx = read.getContext('2d', { willReadFrequently: true });
            if (!ctx || !read.width || !read.height) throw new Error('no canvas');
            ctx.drawImage(image, frame.cutX, frame.cutY, read.width, read.height, 0, 0, read.width, read.height);
            const pixels = ctx.getImageData(0, 0, read.width, read.height).data;
            const sheet = bakeFlowerStripSway(pixels, read.width, read.height);
            const canvas = textures.createCanvas(key, sheet.width, sheet.height);
            if (!canvas) throw new Error('no canvas texture');
            const data = canvas.getContext().createImageData(sheet.width, sheet.height);
            data.data.set(sheet.pixels);
            canvas.getContext().putImageData(data, 0, 0);
            for (const cut of sheet.frames) canvas.add(cut.name, 0, cut.x, cut.y, cut.w, cut.h);
            canvas.refresh();
            canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
            return key;
        } catch {
            if (textures.exists(key)) textures.remove(key);
            this.failed.add(stripKey);
            return null;
        }
    }

    /**
     * One bed: its images (all on sway textures), the stage frame they show,
     * its motion and the world column the gust reads. Set to this tick's
     * frame at once, so a redraw never flashes the rest pose.
     */
    add(images: readonly Phaser.GameObjects.Image[], stage: number, motion: PlantMotion, x: number): void {
        if (!images.length) return;
        const row: Row = { images, stage, motion, x, shift: Number.NaN };
        this.rows.add(row);
        images[0].once(Phaser.GameObjects.Events.DESTROY, () => this.rows.delete(row));
        this.apply(row, this.scene.time?.now ?? 0, this.reducedMotion());
    }

    /** The scene's update: each bed's frame for `timeMs`. */
    update(timeMs: number): void {
        const reduced = this.reducedMotion();
        for (const row of this.rows) this.apply(row, timeMs, reduced);
    }

    /** How many beds are swaying (or holding at rest under Reduce Motion). */
    count(): number {
        return this.rows.size;
    }

    destroy(): void {
        this.rows.clear();
    }

    private apply(row: Row, timeMs: number, reduced: boolean): void {
        const shift = flowerSwayShift(row.motion, row.x, timeMs, reduced);
        if (shift === row.shift) return;
        row.shift = shift;
        const name = flowerStripSwayFrameName(row.stage, shift);
        for (const image of row.images) if (image.active) image.setFrame(name);
    }
}

interface Row {
    readonly images: readonly Phaser.GameObjects.Image[];
    readonly stage: number;
    readonly motion: PlantMotion;
    readonly x: number;
    shift: number;
}
