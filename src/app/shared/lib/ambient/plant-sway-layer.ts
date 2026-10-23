import Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { SceneLoadCancelled, SceneLoadVisit } from '../dungeon/scene-load-visit';
import { RustleTracker } from './ambient-anims';
import type { RustleBody } from './ambient-anims';
import { bakeShearFrames, plantMotion, plantShift, shearFrameIndex } from './plant-sway';
import type { PlantMotion, PlantSwayKind } from './plant-sway';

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

export interface PlantSwayLayerOptions {
    readonly plants: readonly PlantSwayDef[];
    /** A sheet path → the URL to load it from. */
    url(path: string): string;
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
    shift: number;
    rustleStart?: number;
}

const sheetKey = (prefix: string, def: PlantSwayDef) => `${prefix}:plant:${def.id}`;
const bakedKey = (prefix: string, def: PlantSwayDef) => `${prefix}:plant-sway:${def.id}`;

/**
 * A map's plants on one visit (`plant-sway.ts` is the motion).
 *
 * Each plant is its own sprite over a sheet of baked shear frames; the scene's
 * update picks each one's frame from its own clock, so a bed is a crowd of
 * plants each doing its own thing, leaning in turn as a gust goes by. A
 * plant whose sheet did not arrive is simply not there (the base painting
 * under it is grass); one that cannot be baked plays its sheet still.
 */
export class PlantSwayLayer {
    private readonly rows: Row[] = [];
    private readonly rustle: RustleTracker;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    static async mount(scene: Phaser.Scene, opts: PlantSwayLayerOptions): Promise<PlantSwayLayer | null> {
        if (!opts.plants.length) return null;
        const visit = new SceneLoadVisit(scene);
        try {
            for (const def of opts.plants) {
                const key = sheetKey(opts.keyPrefix, def);
                if (!scene.textures.exists(key) && !scene.textures.exists(bakedKey(opts.keyPrefix, def))) {
                    scene.load.image(key, opts.url(def.sheet));
                }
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

    private constructor(private readonly scene: Phaser.Scene, private readonly opts: PlantSwayLayerOptions) {
        const max = BALANCE.plantSway.maxShiftPx;
        for (const def of opts.plants) {
            const key = this.texture(def);
            if (!key) continue;
            const baked = key === bakedKey(opts.keyPrefix, def);
            const sprite = scene.add
                .sprite(Math.round(def.x) - (baked ? max : 0), Math.round(def.y), key, baked ? shearFrameIndex(0) : undefined)
                .setOrigin(0, 0)
                .setDepth(opts.depthFor(def))
                .setName(`plant:${def.id}`);
            opts.registerLighting?.(sprite);
            this.rows.push({ def, sprite, motion: plantMotion(def.kind, def.seed), shift: 0 });
        }
        this.rustle = new RustleTracker(
            this.rows
                .filter(row => row.def.kind === 'bush')
                .map(row => ({ id: row.def.id, rect: { x: row.def.x, y: row.def.y, w: row.sprite.width - (this.isBaked(row) ? 2 * max : 0), h: row.sprite.height } })),
        );
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    private isBaked(row: Row): boolean {
        return row.sprite.texture.key === bakedKey(this.opts.keyPrefix, row.def);
    }

    /** The plant's baked shear sheet (made once a session), else its plain sheet; null when neither arrived. */
    private texture(def: PlantSwayDef): string | null {
        const { textures } = this.scene;
        const baked = bakedKey(this.opts.keyPrefix, def);
        if (textures.exists(baked)) return baked;
        const key = sheetKey(this.opts.keyPrefix, def);
        if (!textures.exists(key)) return null;
        try {
            const source = textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
            const w = source.width;
            const h = source.height;
            const scratch = document.createElement('canvas');
            scratch.width = w;
            scratch.height = h;
            const sctx = scratch.getContext('2d');
            if (!sctx || !w || !h) return key;
            sctx.drawImage(source, 0, 0);
            const sheet = bakeShearFrames(sctx.getImageData(0, 0, w, h).data, w, h, def.pivot.y);
            const canvas = textures.createCanvas(baked, sheet.frameWidth * sheet.frames, sheet.height);
            if (!canvas) return key;
            const ctx = canvas.getContext();
            const image = ctx.createImageData(sheet.frameWidth * sheet.frames, sheet.height);
            image.data.set(sheet.pixels);
            ctx.putImageData(image, 0, 0);
            for (let frame = 0; frame < sheet.frames; frame++) {
                canvas.add(frame, 0, frame * sheet.frameWidth, 0, sheet.frameWidth, sheet.height);
            }
            canvas.refresh();
            canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
            // The plain sheet is only the bake's input.
            textures.remove(key);
            return baked;
        } catch {
            if (textures.exists(baked)) textures.remove(baked);
            return key;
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
            if (!this.isBaked(row)) continue;
            const rustling = row.rustleStart !== undefined && time - row.rustleStart < rustleMs;
            if (!rustling) row.rustleStart = undefined;
            const shift = plantShift(row.motion, row.def.x + row.def.pivot.x, time, reduced, rustling ? time - (row.rustleStart ?? time) : undefined);
            if (shift === row.shift) continue;
            row.shift = shift;
            row.sprite.setFrame(shearFrameIndex(shift));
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
