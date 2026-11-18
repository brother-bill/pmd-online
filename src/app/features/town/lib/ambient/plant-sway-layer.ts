import Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../core/scenes/base/scene-load-visit';
import { RustleTracker } from './ambient-anims';
import type { RustleBody } from './ambient-anims';
import { bakeShearFrames, packShearSheets, plantMotion, plantShift, shearFrameIndex } from '../../../../shared/lib/motion/plant-sway';
import type { PlantMotion, PlantSwayKind } from '../../../../shared/lib/motion/plant-sway';

/** One plant, as a map's contract places it. */
export interface PlantSwayDef {
    readonly id: string;
    readonly kind: PlantSwayKind;
    readonly sheet: string;
    /** Top-left, world px. */
    readonly x: number;
    readonly y: number;
    /** Its base in its sheet's px: the point that never moves. */
    readonly pivot: { readonly x: number; readonly y: number };
    readonly seed: number;
    /** The row it sorts on, when the map says. */
    readonly footY?: number;
}

/** Where a sheet's pixels already are: a frame of a loaded atlas (a map's sprite atlas). */
export interface SheetSource {
    readonly key: string;
    readonly frame?: string;
}

export interface PlantSwayLayerOptions {
    readonly plants: readonly PlantSwayDef[];
    /** A sheet path → the URL to load it from. */
    url(path: string): string;
    /**
     * A sheet already in the texture manager (the map's atlas), or null to
     * load it on its own from `url`. Read at mount and at the bake.
     */
    source?(sheet: string): SheetSource | null;
    /** Texture key prefix: one map's sheets never stand in for another's. */
    readonly keyPrefix: string;
    /** The plant's depth: by its base's world row, as everything with feet sorts. */
    depthFor(plant: PlantSwayDef): number;
    /** Read every frame: a Settings change applies at once. */
    reducedMotion(): boolean;
    /** Everyone whose feet can rustle a bush. */
    bodies(): readonly RustleBody[];
    registerLighting?(sprite: Phaser.GameObjects.Sprite): void;
    /** Is the visit that asked still the live one? Checked after the load. */
    current(): boolean;
}

/** What a probe reads back (`__pmdTestApi.squareV5`). */
export interface PlantSwayReport {
    readonly plants: readonly { id: string; kind: PlantSwayKind; shift: number; rustling: boolean; depth: number; x: number }[];
}

interface Row {
    readonly def: PlantSwayDef;
    readonly sprite: Phaser.GameObjects.Sprite;
    readonly motion: PlantMotion;
    /** Its shear frames' names on the shared bake, -max..+max; null when it plays its sheet still. */
    readonly frames: readonly string[] | null;
    /** The plant's own width (a baked frame is `2·maxShift` wider). */
    readonly width: number;
    shift: number;
    rustleStart?: number;
}

const sheetKey = (prefix: string, def: PlantSwayDef) => `${prefix}:plant:${def.id}`;
const frameName = (def: PlantSwayDef, index: number) => `${def.id}#${index}`;
/** The width the shared bake's canvas starts at; a wider sheet widens it. */
const BAKE_WIDTH = 1024;

/**
 * Which plants a bake holds, and from which pixels: equal for equal plant
 * sets, so a re-entry finds its bake and a different map (or a re-cut atlas)
 * bakes its own.
 */
function bakeSignature(plants: readonly PlantSwayDef[], source: (def: PlantSwayDef) => SheetSource | null): string {
    let h = 0x811c9dc5;
    const mix = (text: string) => {
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    };
    for (const def of plants) {
        const from = source(def);
        mix(`${def.id}\u0000${def.sheet}\u0000${def.pivot.y}\u0000${from?.key ?? ''}\u0000${from?.frame ?? ''}\u0001`);
    }
    mix(`${BALANCE.plantSway.maxShiftPx}`);
    return h.toString(16).padStart(8, '0');
}

/**
 * A map's plants on one visit (`plant-sway.ts` is the motion).
 *
 * Each plant is its own sprite over its baked shear frames; the scene's
 * update picks each one's frame from its own clock, so a bed is a crowd of
 * plants each doing its own thing, leaning in turn as a gust goes by. A
 * plant whose sheet did not arrive is simply not there (the base painting
 * under it is grass); if the bake cannot read pixels, plants play their
 * sheets still.
 *
 * Every plant's frames are baked onto ONE canvas texture, once a session:
 * one pixel read per source image (the map's atlas is one), one upload, and
 * one texture for the whole crowd, so the renderer draws them in one batch
 * rather than switching texture per plant (v5 has 191).
 */
export class PlantSwayLayer {
    private readonly rows: Row[] = [];
    private readonly rustle: RustleTracker;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    static async mount(scene: Phaser.Scene, opts: PlantSwayLayerOptions): Promise<PlantSwayLayer | null> {
        if (!opts.plants.length) return null;
        const bakedKey = PlantSwayLayer.bakedKey(opts);
        const visit = new SceneLoadVisit(scene);
        try {
            const baked = scene.textures.exists(bakedKey) ? scene.textures.get(bakedKey) : null;
            for (const def of opts.plants) {
                // A plant an earlier visit baked, or one the map's atlas holds, needs no file;
                // one whose file failed then is fetched again (and plays still this visit).
                if (baked?.has(frameName(def, 0)) || opts.source?.(def.sheet)) continue;
                const key = sheetKey(opts.keyPrefix, def);
                if (!scene.textures.exists(key)) scene.load.image(key, opts.url(def.sheet));
            }
            if (scene.load.list.size > 0) await visit.start();
        } catch (error) {
            if (error instanceof SceneLoadCancelled) return null;
            throw error;
        } finally {
            visit.close();
        }
        if (!opts.current()) return null;
        return new PlantSwayLayer(scene, opts);
    }

    /** The shared bake's key for these plants from these sources. */
    private static bakedKey(opts: PlantSwayLayerOptions): string {
        // By the map's atlas sources only: a plant's own sheet is gone once baked.
        return `${opts.keyPrefix}:plant-sway:${bakeSignature(opts.plants, def => opts.source?.(def.sheet) ?? null)}`;
    }

    /** Where a plant's plain pixels are now: the map's atlas, or its own loaded sheet; null when neither. */
    private static sourceOf(scene: Phaser.Scene, opts: PlantSwayLayerOptions, def: PlantSwayDef): SheetSource | null {
        const shared = opts.source?.(def.sheet);
        if (shared) return shared;
        const key = sheetKey(opts.keyPrefix, def);
        return scene.textures.exists(key) ? { key } : null;
    }

    private constructor(private readonly scene: Phaser.Scene, private readonly opts: PlantSwayLayerOptions) {
        const max = BALANCE.plantSway.maxShiftPx;
        const bakedKey = PlantSwayLayer.bakedKey(opts);
        const baked = scene.textures.exists(bakedKey) || this.bake(bakedKey);
        for (const def of opts.plants) {
            const frames = baked && scene.textures.get(bakedKey).has(frameName(def, 0))
                ? Array.from({ length: 2 * max + 1 }, (_, index) => frameName(def, index))
                : null;
            const plain = frames ? null : PlantSwayLayer.sourceOf(scene, opts, def);
            if (!frames && !plain) continue;
            const sprite = frames
                ? scene.add.sprite(Math.round(def.x) - max, Math.round(def.y), bakedKey, frames[shearFrameIndex(0)])
                : scene.add.sprite(Math.round(def.x), Math.round(def.y), plain!.key, plain!.frame);
            sprite.setOrigin(0, 0).setDepth(opts.depthFor(def)).setName(`plant:${def.id}`);
            opts.registerLighting?.(sprite);
            const width = frames ? sprite.width - 2 * max : sprite.width;
            this.rows.push({ def, sprite, motion: plantMotion(def.kind, def.seed), frames, width, shift: 0 });
        }
        this.rustle = new RustleTracker(
            this.rows
                .filter(row => row.def.kind === 'bush')
                .map(row => ({ id: row.def.id, rect: { x: row.def.x, y: row.def.y, w: row.width, h: row.sprite.height } })),
        );
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    /**
     * Bake every plant whose pixels are here onto one canvas texture under
     * `key`, frames `<id>#<index>`. False when nothing could be read (no
     * canvas, a tainted image), and the plants then play their sheets still.
     */
    private bake(key: string): boolean {
        const { textures } = this.scene;
        const max = BALANCE.plantSway.maxShiftPx;
        const frameCount = 2 * max + 1;
        const reads = new Map<CanvasImageSource, ImageData | null>();
        const pixelsOf = (image: HTMLImageElement | HTMLCanvasElement): ImageData | null => {
            if (reads.has(image)) return reads.get(image)!;
            let data: ImageData | null = null;
            const w = image.width;
            const h = image.height;
            const scratch = document.createElement('canvas');
            scratch.width = w;
            scratch.height = h;
            const ctx = scratch.getContext('2d', { willReadFrequently: true });
            if (ctx && w && h) {
                ctx.drawImage(image, 0, 0);
                data = ctx.getImageData(0, 0, w, h);
            }
            reads.set(image, data);
            return data;
        };
        const sheets: { def: PlantSwayDef; frameWidth: number; height: number; pixels: Uint8ClampedArray; plainKey?: string }[] = [];
        try {
            for (const def of this.opts.plants) {
                const from = PlantSwayLayer.sourceOf(this.scene, this.opts, def);
                if (!from) continue;
                const frame = textures.getFrame(from.key, from.frame);
                const image = frame?.source?.image as HTMLImageElement | HTMLCanvasElement | undefined;
                const read = image ? pixelsOf(image) : null;
                if (!frame || !read) continue;
                const w = frame.cutWidth;
                const h = frame.cutHeight;
                const plain = new Uint8ClampedArray(w * h * 4);
                for (let row = 0; row < h; row++) {
                    const start = ((frame.cutY + row) * read.width + frame.cutX) * 4;
                    plain.set(read.data.subarray(start, start + w * 4), row * w * 4);
                }
                const sheet = bakeShearFrames(plain, w, h, def.pivot.y, max);
                sheets.push({ def, frameWidth: sheet.frameWidth, height: h, pixels: sheet.pixels, plainKey: from.frame === undefined ? from.key : undefined });
            }
            if (!sheets.length) return false;
            const layout = packShearSheets(sheets.map(sheet => ({ id: sheet.def.id, w: sheet.frameWidth * frameCount, h: sheet.height })), BAKE_WIDTH);
            const canvas = textures.createCanvas(key, layout.width, layout.height);
            if (!canvas) return false;
            const all = new Uint8ClampedArray(layout.width * layout.height * 4);
            for (const sheet of sheets) {
                const cell = layout.cells.get(sheet.def.id)!;
                const rowBytes = sheet.frameWidth * frameCount * 4;
                const put = (srcRow: number, destRow: number) => {
                    const from = srcRow * rowBytes;
                    all.set(sheet.pixels.subarray(from, from + rowBytes), (destRow * layout.width + cell.x) * 4);
                };
                for (let row = 0; row < sheet.height; row++) put(row, cell.y + row);
                // The edge rows once more outside the sheet: a lone texture's clamp.
                put(0, cell.y - 1);
                put(sheet.height - 1, cell.y + sheet.height);
                for (let index = 0; index < frameCount; index++) {
                    canvas.add(frameName(sheet.def, index), 0, cell.x + index * sheet.frameWidth, cell.y, sheet.frameWidth, sheet.height);
                }
            }
            const image = canvas.getContext().createImageData(layout.width, layout.height);
            image.data.set(all);
            canvas.getContext().putImageData(image, 0, 0);
            canvas.refresh();
            canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
            // A plant's own sheet is only the bake's input; an atlas is the map's.
            for (const sheet of sheets) if (sheet.plainKey) textures.remove(sheet.plainKey);
            return true;
        } catch {
            if (textures.exists(key)) textures.remove(key);
            return false;
        }
    }

    private update(time: number): void {
        if (this.dead) return;
        const reduced = this.opts.reducedMotion();
        if (!reduced) {
            for (const id of this.rustle.update(this.opts.bodies(), time)) {
                const row = this.rows.find(candidate => candidate.def.id === id);
                if (row) row.rustleStart = time;
            }
        }
        const rustleMs = BALANCE.plantSway.rustle.ms;
        for (const row of this.rows) {
            if (!row.frames) continue;
            const rustling = row.rustleStart !== undefined && time - row.rustleStart < rustleMs;
            if (!rustling) row.rustleStart = undefined;
            const shift = plantShift(row.motion, row.def.x + row.def.pivot.x, time, reduced, rustling ? time - (row.rustleStart ?? time) : undefined);
            if (shift === row.shift) continue;
            row.shift = shift;
            row.sprite.setFrame(row.frames[shearFrameIndex(shift)]);
        }
    }

    report(): PlantSwayReport {
        const now = this.scene.time?.now ?? 0;
        return {
            plants: this.rows.map(row => ({
                id: row.def.id,
                kind: row.def.kind,
                shift: row.shift,
                rustling: row.rustleStart !== undefined && now - row.rustleStart < BALANCE.plantSway.rustle.ms,
                depth: row.sprite.depth,
                x: row.def.x,
            })),
        };
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        for (const row of this.rows) row.sprite.destroy();
        this.rows.length = 0;
    };
}
