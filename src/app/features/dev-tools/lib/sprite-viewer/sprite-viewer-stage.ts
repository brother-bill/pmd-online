import Phaser from 'phaser';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import type { OffsetFrame } from '../../../../shared/lib/sprites/accessory-pose';
import { provideSpriteFallback } from '../../../../shared/lib/pokemon-sprite/sprite-fallback';
import { paintSpottedStills, spindaCoatOfVariant, stockAtlasKey } from '../../../../shared/lib/pokemon-sprite/spotted-atlas';
import type { SpottedStill } from '../../../../shared/lib/pokemon-sprite/spotted-atlas';
import { pmdDirIndex } from '../../../../shared/lib/grid/grid-util';
import type {
    SheetSize,
    SpriteViewerFrameState,
    SpriteViewerLoadResult,
    SpriteViewerMissingFile,
    SpriteViewerStage,
    SpriteViewerStageOptions,
} from './sprite-viewer';

/**
 * The sprite viewer's Phaser half: a small game of its own inside the
 * dialog, drawing one Pokémon through the SAME `PokemonSpriteManager` and
 * `PMDAnimationDriver` every scene uses, so a bug in either shows here.
 *
 * A game of its own rather than a scene in the main one, because the viewer
 * opens over anything (the title screen, Settings, a dungeon floor), and the
 * main game's scenes keep their input and cameras. Its input is off: the
 * dialog's buttons drive it, and the walker's keys are never captured twice.
 * The manager is built directly, never through `PokemonLoaderService`, whose
 * cache would hand the viewer's scene the game's own managers and cancel them.
 *
 * The load is narrowed like the game's (an `Idle` scope) and widened on
 * demand with `loadAnimations`, the same path a driver's upgrade takes.
 */

/** The canvas's own pixel size; the dialog scales it up, pixelated. */
const STAGE_WIDTH = 320;
const STAGE_HEIGHT = 240;
/** Room kept around the frame box when the camera zoom is picked. */
const STAGE_MARGIN_PX = 24;
const MAX_ZOOM = 8;

/** The O overlay's colours (`DungeonPlayer.drawOffsetPoints`). */
const OFFSET_COLORS: Record<string, number> = {
    black: 0x000000,
    green: 0x00ff00,
    red: 0xff0000,
    blue: 0x0000ff,
};
const FRAME_BOX_COLOR = 0xffffff;
const ANCHOR_COLOR = 0xffd76a;

/** Exported for its spec, which runs the stage over the fake scene. */
export class SpriteViewerScene extends Phaser.Scene {
    private readyResolve!: () => void;
    readonly ready = new Promise<void>(resolve => (this.readyResolve = resolve));
    /** Called every frame, after the animations have advanced. */
    tick: () => void = () => undefined;

    constructor() {
        super({ key: 'SpriteViewerScene' });
    }

    create(): void {
        this.cameras.main.centerOn(0, 0);
        this.readyResolve();
    }

    override update(): void {
        this.tick();
    }
}

/** Exported for its spec; the dialog gets one from `createSpriteViewerStage`. */
export class PhaserSpriteViewerStage implements SpriteViewerStage {
    private manager?: PokemonSpriteManager;
    /** The species on the stage, once its manifest is in. */
    private speciesId: string | null = null;
    private driver?: PMDAnimationDriver;
    private body?: Phaser.GameObjects.Sprite;
    private shadow?: Phaser.GameObjects.Sprite;
    private readonly overlay: Phaser.GameObjects.Graphics;
    private readonly missing: SpriteViewerMissingFile[] = [];
    private animation: string | null = null;
    private direction: Direction8 = 'down';
    private loop = true;
    private speed = 1;
    private showShadow = true;
    private showOverlay = false;
    /** Paused by the dialog (pause or a step), as opposed to a one-shot that ended. */
    private paused = false;
    /** Bumped by each species load, so a slow one that lands late is dropped. */
    private generation = 0;
    /** The same for a spot seed: the last one asked for is the one drawn. */
    private spotsPick = 0;
    private destroyed = false;
    private lastReport = '';

    constructor(
        private readonly game: Phaser.Game,
        private readonly scene: SpriteViewerScene,
        private readonly options: SpriteViewerStageOptions,
    ) {
        this.overlay = scene.add.graphics().setDepth(20);
        scene.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
            const status = file.xhrLoader?.status ?? 0;
            const url = typeof file.url === 'string' ? file.url : String(file.src ?? file.key);
            if (!this.missing.some(m => m.url === url)) this.missing.push({ url, status });
        });
        scene.tick = () => this.onTick();
    }

    async loadSpecies(id: string, variantId?: string): Promise<SpriteViewerLoadResult> {
        const generation = ++this.generation;
        this.clearSprite();
        this.missing.length = 0;
        const manager = new PokemonSpriteManager(this.scene, id, {
            resolveUrl: this.options.resolveUrl,
            animations: ['Idle'],
        });
        this.manager = manager;
        try {
            await manager.loadStandalone(variantId ? { variantId } : undefined);
        } catch {
            /* reported below: the manifest is missing, and the loader said which file */
        }
        if (generation !== this.generation || this.destroyed) {
            manager.destroy();
            return { ok: false, missing: [] };
        }
        const manifest = manager.getManifest();
        if (!manifest) {
            const url = this.options.resolveUrl(`sprites/${id.padStart(4, '0')}/manifest.json`);
            if (this.missing.length === 0) this.missing.push({ url, status: 0 });
            return { ok: false, missing: [...this.missing] };
        }
        this.buildSprite(manager, id);
        return { ok: true, manifest, variantId: manager.getCurrentVariantId() };
    }

    async switchVariant(variantId: string): Promise<boolean> {
        const manager = this.manager;
        if (!manager || this.destroyed) return false;
        const generation = this.generation;
        await manager.switchVariant(variantId).catch(() => undefined);
        // A new spot seed took this manager's place meanwhile: the coat was
        // still asked for, so put it on the new one.
        if (manager !== this.manager) return generation === this.generation && this.switchVariant(variantId);
        if (this.animation) await this.play(this.animation, this.direction);
        return manager.getCurrentVariantId() === variantId;
    }

    async setSpots(seed: number | null): Promise<boolean> {
        const current = this.manager;
        const id = this.speciesId;
        if (!current || id === null || this.destroyed) return false;
        const pick = ++this.spotsPick;
        const generation = this.generation;
        // A manager of its own per seed, as `PokemonLoaderService` gives the
        // game: the seed is the coat's (`SpriteVariant.spots`). The old one
        // keeps its holds until the new one is drawn, so the stock sheets
        // both paint from are not downloaded again.
        const next = new PokemonSpriteManager(this.scene, id, {
            resolveUrl: this.options.resolveUrl,
            animations: this.animation && this.animation !== 'Idle' ? ['Idle', this.animation] : ['Idle'],
        });
        const variantId = current.getCurrentVariantId();
        try {
            await next.loadStandalone({ variantId, ...(seed === null ? {} : { spots: seed }) });
            // The coat or the animation may have been changed while this painted.
            const wanted = this.manager?.getCurrentVariantId();
            if (wanted && wanted !== variantId) await next.switchVariant(wanted);
            if (this.animation) await next.loadAnimations([this.animation]);
        } catch {
            /* a file that failed is in `missing`; the sprite falls back as in the game */
        }
        if (pick !== this.spotsPick || generation !== this.generation || this.destroyed || !next.getManifest()) {
            next.destroy();
            return false;
        }
        const animation = this.animation;
        const heldFrame = Math.max(0, this.frameIndex());
        this.clearSprite();
        this.manager = next;
        this.buildSprite(next, id);
        this.animation = animation;
        this.restart();
        if (this.paused) this.holdFrame(heldFrame);
        return true;
    }

    spotStills(seeds: readonly number[]): readonly SpottedStill[] {
        const manager = this.manager;
        if (!manager || this.destroyed) return [];
        const animation = ['Idle', 'Walk'].find(name => manager.hasAnimationLoaded(name));
        if (!animation) return [];
        const stock = stockAtlasKey(manager.getAnimTextureKey(animation));
        return paintSpottedStills(this.scene.textures, stock, `${animation}-Anim_000_000.png`, {
            animation,
            coat: spindaCoatOfVariant(manager.getCurrentVariantId()),
            offsets: manager.getFrameOffsetData(animation, stock),
        }, seeds);
    }

    async play(animation: string, direction: Direction8): Promise<boolean> {
        const manager = this.manager;
        if (!manager || !this.driver || this.destroyed) return false;
        this.animation = animation;
        this.direction = direction;
        const generation = this.generation;
        await manager.loadAnimations([animation]).catch(() => undefined);
        if (this.destroyed) return false;
        // As `switchVariant`: a new spot seed's manager still owes this animation.
        if (manager !== this.manager) {
            return generation === this.generation && this.animation === animation && this.play(animation, this.direction);
        }
        this.paused = false;
        this.restart();
        this.fitCamera();
        return manager.hasAnimationLoaded(animation);
    }

    async loadAll(): Promise<void> {
        const manager = this.manager;
        const manifest = manager?.getManifest();
        if (!manager || !manifest) return;
        const names = Object.keys(manifest.variants[manager.getCurrentVariantId()]?.animations ?? {});
        await manager.loadAnimations(names).catch(() => undefined);
    }

    setDirection(direction: Direction8): void {
        this.direction = direction;
        if (this.animation) {
            const wasPaused = this.paused;
            const index = this.frameIndex();
            this.restart();
            if (wasPaused) this.holdFrame(Math.max(0, index));
        }
    }

    setLoop(loop: boolean): void {
        this.loop = loop;
        if (loop && this.animation && !this.paused && !this.body?.anims.isPlaying) this.restart();
    }

    setSpeed(speed: number): void {
        this.speed = speed;
        this.applySpeed();
    }

    setShadow(visible: boolean): void {
        this.showShadow = visible;
        this.shadow?.setAlpha(visible ? 1 : 0);
    }

    setOverlay(visible: boolean): void {
        this.showOverlay = visible;
        if (!visible) this.overlay.clear();
    }

    pause(): void {
        this.paused = true;
        this.body?.anims.pause();
        this.shadow?.anims.pause();
    }

    resume(): void {
        if (!this.body || !this.animation) return;
        this.paused = false;
        if (this.body.anims.isPaused) {
            this.body.anims.resume();
            this.shadow?.anims.resume();
        }
        // A one-shot that ran out is not paused, it is over: play it again.
        if (!this.body.anims.isPlaying) this.restart();
    }

    step(delta: 1 | -1): void {
        const frames = this.currentFrames();
        if (frames.length === 0) return;
        this.pause();
        const index = this.frameIndex();
        this.holdFrame((Math.max(0, index) + delta + frames.length) % frames.length);
    }

    sheetSize(animation: string): SheetSize | null {
        const manager = this.manager;
        if (!manager || !manager.hasAnimationLoaded(animation)) return null;
        // The sheet as it was downloaded: a painted copy is repacked (doc 94 §18).
        const key = stockAtlasKey(manager.getAnimTextureKey(animation));
        if (!this.scene.textures.exists(key)) return null;
        const source = this.scene.textures.get(key).getSourceImage() as { width?: number; height?: number };
        if (!source?.width || !source.height) return null;
        return { width: source.width, height: source.height };
    }

    sheetDirections(animation: string): readonly Direction8[] | null {
        const manager = this.manager;
        return manager?.hasAnimationLoaded(animation) ? manager.getAvailableDirections(animation) : null;
    }

    missingFiles(): readonly SpriteViewerMissingFile[] {
        return [...this.missing];
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.generation++;
        this.clearSprite();
        this.game.destroy(true);
    }

    // ------------------------------------------------------------ internals

    private buildSprite(manager: PokemonSpriteManager, id: string): void {
        this.speciesId = id;
        this.driver = new PMDAnimationDriver(this.scene, manager, id);
        const { sprite, shadow } = this.driver.initSprites(0, 0);
        this.body = sprite;
        this.shadow = shadow;
        this.setShadow(this.showShadow);
        sprite.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
            if (this.loop && !this.paused) this.restart();
        });
        sprite.on(Phaser.Animations.Events.ANIMATION_REPEAT, () => {
            // A looping animation (Idle) with Loop off stops at the end of a cycle.
            if (!this.loop) this.pause();
        });
        this.animation = null;
    }

    private clearSprite(): void {
        this.body?.destroy();
        this.shadow?.destroy();
        this.body = undefined;
        this.shadow = undefined;
        this.driver = undefined;
        this.manager?.destroy();
        this.manager = undefined;
        this.speciesId = null;
        this.overlay.clear();
        this.report();
    }

    /** Play the current animation from its first frame, through the driver. */
    private restart(): void {
        if (!this.driver || !this.animation) return;
        this.driver.playNamed(this.animation, this.direction);
        this.applySpeed();
    }

    private applySpeed(): void {
        if (this.body) this.body.anims.timeScale = this.speed;
        if (this.shadow) this.shadow.anims.timeScale = this.speed;
    }

    /** The playing animation's frames on the body, as Phaser holds them. */
    private currentFrames(): Phaser.Animations.AnimationFrame[] {
        return this.body?.anims.currentAnim?.frames ?? [];
    }

    /** Which of those frames is on screen, read off the body's texture frame. */
    private frameIndex(): number {
        const body = this.body;
        if (!body) return -1;
        return this.currentFrames().findIndex(f => f.frame === body.frame);
    }

    /** Pause on frame `index`, on the body and on its shadow. */
    private holdFrame(index: number): void {
        const bodyFrames = this.currentFrames();
        const frame = bodyFrames[index];
        if (!frame || !this.body) return;
        this.body.anims.pause(frame);
        const shadowFrame = this.shadow?.anims.currentAnim?.frames[index];
        if (shadowFrame) this.shadow?.anims.pause(shadowFrame);
    }

    /** Integer zoom that fits the current animation's frame box in the canvas. */
    private fitCamera(): void {
        const size = this.animation ? this.manager?.getFrameSize(this.animation) : null;
        if (!size) return;
        const [w, h] = size;
        const fit = Math.min(
            (STAGE_WIDTH - STAGE_MARGIN_PX) / Math.max(1, w),
            (STAGE_HEIGHT - STAGE_MARGIN_PX) / Math.max(1, h),
        );
        const camera = this.scene.cameras.main;
        camera.setZoom(Math.max(1, Math.min(MAX_ZOOM, Math.floor(fit))));
        camera.centerOn(0, 0);
    }

    private onTick(): void {
        if (this.showOverlay) this.drawOverlay();
        this.report();
    }

    /** Tell the dialog what is on screen, only when it changed. */
    private report(): void {
        const body = this.body;
        const state: SpriteViewerFrameState = {
            animation: this.animation,
            direction: this.direction,
            index: body ? this.frameIndex() : -1,
            count: this.currentFrames().length,
            playing: !!body?.anims.isPlaying && !this.paused,
        };
        const key = `${state.animation}|${state.direction}|${state.index}|${state.count}|${state.playing}`;
        if (key === this.lastReport) return;
        this.lastReport = key;
        this.options.onFrame(state);
    }

    /**
     * Frame box, anchor and offset points (the O overlay's data, drawn with
     * `DungeonPlayer.drawOffsetPoints`'s formula), in world pixels under the
     * camera's zoom.
     */
    private drawOverlay(): void {
        const g = this.overlay;
        g.clear();
        const body = this.body;
        const manager = this.manager;
        if (!body || !manager || !this.animation) return;
        const zoom = this.scene.cameras.main.zoom || 1;
        const w = body.width;
        const h = body.height;
        g.lineStyle(1 / zoom, FRAME_BOX_COLOR, 0.9);
        g.strokeRect(body.x - w / 2, body.y - h / 2, w, h);

        // Two screen px thick and five world px long: the anchor sits under
        // the body point, and a hairline there was lost in the sprite.
        g.lineStyle(2 / zoom, ANCHOR_COLOR, 1);
        g.lineBetween(body.x - 5, body.y, body.x + 5, body.y);
        g.lineBetween(body.x, body.y - 5, body.x, body.y + 5);

        const offsets = manager.getFrameOffsetData(this.animation, body.texture.key);
        const index = this.frameIndex();
        const frame: OffsetFrame | undefined =
            index >= 0 ? offsets?.[pmdDirIndex(this.direction)]?.frames?.[index] : undefined;
        if (!frame) return;
        for (const [color, points] of Object.entries(frame)) {
            for (const point of points ?? []) {
                const x = body.x + (point.x - w / 2);
                const y = body.y + (point.y - h / 2);
                // A white rim, so the black head point reads on the backdrop.
                g.fillStyle(0xffffff, 1).fillRect(x - 0.5, y - 0.5, 2, 2);
                g.fillStyle(OFFSET_COLORS[color] ?? 0xff00ff, 1).fillRect(x, y, 1, 1);
            }
        }
    }
}

/** Boot the viewer's own game into `options.parent` and resolve once its scene is up. */
export async function createSpriteViewerStage(
    options: SpriteViewerStageOptions,
): Promise<SpriteViewerStage> {
    const scene = new SpriteViewerScene();
    const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: options.parent,
        width: STAGE_WIDTH,
        height: STAGE_HEIGHT,
        backgroundColor: '#2b3550',
        banner: false,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: false, touch: false, gamepad: false },
        render: { antialias: false, pixelArt: true, roundPixels: true },
        scene: [scene],
    });
    // The fallback chain (base coat, then the Substitute) reads its URLs
    // from the game it runs in, as the main game's does.
    provideSpriteFallback(game, {
        resolveUrl: options.resolveUrl,
        report: fault => console.warn(`[SpriteViewer] fallback: ${fault.species} (${fault.variant}) ${fault.reason}`),
    });
    await scene.ready;
    return new PhaserSpriteViewerStage(game, scene, options);
}

