import Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../shared/lib/dungeon/scene-load-visit';
import { RustleTracker, ambientFrame, ambientRowDepth, cyclePalette, maskKeeps } from './ambient-anims';
import type { AmbientAnimDef, RustleBody } from './ambient-anims';

export interface AmbientAnimDepths {
    /** Water, flowers, bushes: over the painting, under anything standing. */
    readonly ground: number;
    /** Trees: their crowns are in the above painting, so over it. */
    readonly above: number;
}

export interface AmbientAnimLayerOptions {
    readonly anims: readonly AmbientAnimDef[];
    readonly depths: AmbientAnimDepths;
    /** A sheet or mask path → the URL to load it from. */
    url(path: string): string;
    /** Texture key prefix: one map's sheets never stand in for another's. */
    readonly keyPrefix: string;
    /** Read every frame: a Settings change applies at once. */
    reducedMotion(): boolean;
    /** Everyone whose feet can rustle a bush: the leader and the peers. */
    bodies(): readonly RustleBody[];
    /** Grade a row with the town's evening, as the painting under it is. */
    registerLighting?(sprite: Phaser.GameObjects.Sprite): void;
    /** Is the visit that asked still the live one? Checked after the load. */
    current(): boolean;
}

/** What a probe reads back (`__pmdTestApi.squareV4`). */
export interface AmbientAnimReport {
    readonly anims: readonly { id: string; kind: string; frame: number; frames: number; rustling: boolean; depth: number }[];
}

interface Row {
    readonly def: AmbientAnimDef;
    readonly sprite: Phaser.GameObjects.Sprite;
    /** Frames and pace as played: a palette-only row plays its cycle. */
    readonly frames: number;
    readonly frameMs: number;
    rustleStart?: number;
}

const sheetKey = (prefix: string, def: AmbientAnimDef) => `${prefix}:anim:${def.id}`;
const maskKey = (prefix: string, def: AmbientAnimDef) => `${prefix}:mask:${def.id}`;
const bakedKey = (prefix: string, def: AmbientAnimDef) => `${prefix}:baked:${def.id}`;

/**
 * The contract's ambient animations on one map visit.
 *
 * Each row is a sprite over its rect, on frame 0 — which is the painting
 * there, so a row that did not load, or reduced motion, shows exactly the
 * static art. Frames step on the scene's update from a seeded clock
 * (`ambientFrame`), not Phaser's animation manager: a few dozen sprites
 * changing frame a handful of times a second, and the rustle can restart a
 * bush's loop without an animation per bush. A mask or a palette cycle is
 * baked once, at mount, into a canvas sheet; nothing is read back per frame.
 */
export class AmbientAnimLayer {
    private readonly rows: Row[] = [];
    private readonly rustle: RustleTracker;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    static async mount(scene: Phaser.Scene, opts: AmbientAnimLayerOptions): Promise<AmbientAnimLayer | null> {
        if (!opts.anims.length) return null;
        const visit = new SceneLoadVisit(scene);
        try {
            for (const def of opts.anims) {
                const key = sheetKey(opts.keyPrefix, def);
                if (!scene.textures.exists(key)) {
                    scene.load.spritesheet(key, opts.url(def.sheet), { frameWidth: def.rect.w, frameHeight: def.rect.h });
                }
                const mask = def.mask;
                if (mask && !scene.textures.exists(maskKey(opts.keyPrefix, def))) {
                    scene.load.image(maskKey(opts.keyPrefix, def), opts.url(mask));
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
        return new AmbientAnimLayer(scene, opts);
    }

    private constructor(private readonly scene: Phaser.Scene, private readonly opts: AmbientAnimLayerOptions) {
        for (const [index, def] of opts.anims.entries()) {
            const played = this.texture(def);
            if (!played) continue;
            const depth = ambientRowDepth(def, index, opts.depths);
            const sprite = scene.add.sprite(def.rect.x, def.rect.y, played.key, 0).setOrigin(0, 0).setDepth(depth);
            opts.registerLighting?.(sprite);
            this.rows.push({ def, sprite, frames: played.frames, frameMs: played.frameMs });
        }
        this.rustle = new RustleTracker(this.rows.filter(row => row.def.kind === 'bush').map(row => row.def));
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    /**
     * The sheet a row plays: the loaded strip as it is, or — with a mask or
     * a palette cycle — a canvas baked from it once. Null when the strip did
     * not arrive (that row stays the painting).
     */
    private texture(def: AmbientAnimDef): { key: string; frames: number; frameMs: number } | null {
        const { textures } = this.scene;
        const key = sheetKey(this.opts.keyPrefix, def);
        if (!textures.exists(key)) return null;
        const mask = def.mask && textures.exists(maskKey(this.opts.keyPrefix, def)) ? maskKey(this.opts.keyPrefix, def) : null;
        const palette = def.frames === 1 ? def.palette : undefined;
        if (!mask && !palette) return { key, frames: def.frames, frameMs: def.frameMs };
        const baked = bakedKey(this.opts.keyPrefix, def);
        const frames = palette ? palette.colours.length : def.frames;
        const frameMs = palette ? palette.stepMs : def.frameMs;
        if (textures.exists(baked)) return { key: baked, frames, frameMs };
        try {
            const { w, h } = def.rect;
            const canvas = textures.createCanvas(baked, w * frames, h);
            if (!canvas) return { key, frames: def.frames, frameMs: def.frameMs };
            const ctx = canvas.getContext();
            const source = textures.get(key).getSourceImage() as CanvasImageSource;
            const maskImage = mask ? textures.get(mask).getSourceImage() as CanvasImageSource & { width: number } : null;
            for (let frame = 0; frame < frames; frame++) {
                const from = palette ? 0 : frame;
                ctx.drawImage(source, from * w, 0, w, h, frame * w, 0, w, h);
                const pixels = ctx.getImageData(frame * w, 0, w, h);
                if (palette) cyclePalette(pixels.data, palette, frame);
                if (maskImage) {
                    // A strip as wide as the sheet masks frame by frame; one frame masks all.
                    const scratch = document.createElement('canvas');
                    scratch.width = w;
                    scratch.height = h;
                    const sctx = scratch.getContext('2d');
                    const mx = maskImage.width >= w * def.frames ? from * w : 0;
                    sctx?.drawImage(maskImage, mx, 0, w, h, 0, 0, w, h);
                    const keep = sctx?.getImageData(0, 0, w, h).data;
                    if (keep) for (let i = 3; i < pixels.data.length; i += 4) {
                        if (!maskKeeps(keep, i)) pixels.data[i] = 0;
                    }
                }
                ctx.putImageData(pixels, frame * w, 0);
                canvas.add(frame, 0, frame * w, 0, w, h);
            }
            canvas.refresh();
            canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
            return { key: baked, frames, frameMs };
        } catch {
            if (textures.exists(baked)) textures.remove(baked);
            return { key, frames: def.frames, frameMs: def.frameMs };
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
        for (const row of this.rows) {
            const frame = ambientFrame(
                { id: row.def.id, kind: row.def.kind, frames: row.frames, frameMs: row.frameMs },
                time,
                reduced,
                reduced ? undefined : row.rustleStart,
            );
            if (Number(row.sprite.frame.name) !== frame) row.sprite.setFrame(frame);
        }
    }

    report(): AmbientAnimReport {
        const now = this.scene.time?.now ?? 0;
        return {
            anims: this.rows.map(row => ({
                id: row.def.id,
                kind: row.def.kind,
                frame: Number(row.sprite.frame.name),
                frames: row.frames,
                rustling: row.rustleStart !== undefined && now - row.rustleStart < row.frameMs * row.frames * BALANCE.ambientAnims.rustleCycles,
                depth: row.sprite.depth,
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
