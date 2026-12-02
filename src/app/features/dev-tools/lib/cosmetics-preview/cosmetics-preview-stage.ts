import Phaser from 'phaser';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { PokemonAccessoryRig } from '../../../../shared/lib/pokemon-sprite/pokemon-accessory-rig';
import { provideSpriteFallback } from '../../../../shared/lib/pokemon-sprite/sprite-fallback';
import { accessoryFrame, anchorPoint, resolveAccessoryPose } from '../../../../shared/lib/sprites/accessory-pose';
import type { AccessoryDefinition, SnapPoint } from '../../../../shared/lib/sprites/accessory-pose';
import { frameToWorld, offsetFrameFor } from '../../../../shared/lib/sprites/body-joints';
import { cosmeticFitFor, loadCosmeticFit } from '../../../../shared/lib/sprites/cosmetic-fit';
import type { PokemonManifest } from '../../../../shared/types/sprite-manifest';
import {
    COSMETIC_ANIMATIONS,
    COSMETIC_GROUND_COLORS,
    COSMETIC_LABEL_COLORS,
    fitZoom,
} from './cosmetics-preview';
import type {
    CosmeticCellReport,
    CosmeticPieceReport,
    CosmeticStageCell,
    CosmeticStageLayout,
    CosmeticStageMissing,
    CosmeticsPreviewStage,
    CosmeticsPreviewStageOptions,
} from './cosmetics-preview';

/**
 * The cosmetics preview's Phaser half: a small game of its own inside the
 * dialog (the sprite viewer's reasons: it opens over any scene, and keeps
 * its input off so the walker's keys are never captured twice).
 *
 * Every figure is a `PMDAnimationDriver` body over a `PokemonSpriteManager`
 * (built directly, never through `PokemonLoaderService`, whose cache would
 * hand this scene the game's own managers), wearing a
 * `PokemonAccessoryRig` built exactly as `PMDAnimationDriver.mountAccessories`
 * builds one: same constructor, same offsets lookup. The rig takes the
 * definitions it is given, so a nudged piece (`nudgedDefinition`) goes
 * through the code a player's hat goes through. Nothing here positions a
 * piece itself; the anchors overlay only READS what the rig used.
 */

/** Never redraw the readout faster than this: the bodies animate at 60fps. */
const REPORT_MS = 250;
const SELECTED_COLOR = 0xffd76a;
const ANCHOR_COLOR = 0xff3dcb;
const PIVOT_COLOR = 0x22e0ff;

class CosmeticsPreviewScene extends Phaser.Scene {
    private readyResolve!: () => void;
    readonly ready = new Promise<void>(resolve => (this.readyResolve = resolve));
    tick: (time: number) => void = () => undefined;

    constructor() {
        super({ key: 'CosmeticsPreviewScene' });
    }

    create(): void {
        this.readyResolve();
    }

    override update(time: number): void {
        this.tick(time);
    }
}

/** One figure on the canvas. */
interface Figure {
    readonly cell: CosmeticStageCell;
    readonly manager: PokemonSpriteManager;
    readonly body: Phaser.GameObjects.Sprite;
    readonly shadow: Phaser.GameObjects.Sprite;
    readonly rig: PokemonAccessoryRig | null;
    readonly scale: number;
}

/** A manager per species and coat, shared by every figure of it. */
type ManagerKey = string;

class PhaserCosmeticsPreviewStage implements CosmeticsPreviewStage {
    private readonly managers = new Map<ManagerKey, Promise<PokemonSpriteManager | null>>();
    private figures: Figure[] = [];
    private readonly ground: Phaser.GameObjects.Graphics;
    private readonly overlay: Phaser.GameObjects.Graphics;
    private labels: Phaser.GameObjects.Text[] = [];
    private anchors = false;
    private playing = true;
    private generation = 0;
    private destroyed = false;
    private lastReportAt = -Infinity;
    private lastReport = '';
    private readonly point: SnapPoint = { x: 0, y: 0 };

    constructor(
        private readonly game: Phaser.Game,
        private readonly scene: CosmeticsPreviewScene,
        private readonly options: CosmeticsPreviewStageOptions,
    ) {
        this.ground = scene.add.graphics().setDepth(-100);
        this.overlay = scene.add.graphics().setDepth(1000);
        scene.tick = time => this.onTick(time);
    }

    async manifest(species: string): Promise<PokemonManifest | null> {
        const manager = await this.managerFor(species, null);
        return (manager?.getManifest() as PokemonManifest | null) ?? null;
    }

    async render(layout: CosmeticStageLayout): Promise<readonly CosmeticStageMissing[]> {
        const generation = ++this.generation;
        const wanted = new Map<ManagerKey, { species: string; variantId: string | null; animations: Set<string> }>();
        for (const cell of layout.cells) {
            const key = managerKey(cell.species, cell.variantId);
            const entry = wanted.get(key) ?? { species: cell.species, variantId: cell.variantId, animations: new Set() };
            entry.animations.add(cell.animation);
            wanted.set(key, entry);
        }
        const missing: CosmeticStageMissing[] = [];
        const ready = new Map<ManagerKey, PokemonSpriteManager>();
        await Promise.all([...wanted].map(async ([key, entry]) => {
            const manager = await this.managerFor(entry.species, entry.variantId);
            if (!manager) {
                missing.push({ species: entry.species, reason: 'no manifest' });
                return;
            }
            const names = [...entry.animations].filter(name => manager.hasAnimationInManifest(name));
            await manager.loadAnimations(names).catch(() => undefined);
            ready.set(key, manager);
        }));
        if (generation !== this.generation || this.destroyed) return missing;

        this.clearFigures();
        this.game.scale.resize(layout.width, layout.height);
        this.scene.cameras.main.setSize(layout.width, layout.height).setScroll(0, 0);
        this.drawGround(layout);
        for (const cell of layout.cells) {
            const manager = ready.get(managerKey(cell.species, cell.variantId));
            if (manager) this.figures.push(this.buildFigure(cell, manager));
        }
        if (!this.playing) this.game.anims.pauseAll();
        this.evictManagers(new Set(wanted.keys()));
        this.lastReport = '';
        this.lastReportAt = -Infinity;
        return missing.sort((a, b) => a.species.localeCompare(b.species));
    }

    setAnchors(on: boolean): void {
        this.anchors = on;
        if (!on) this.overlay.clear();
    }

    setPlaying(on: boolean): void {
        this.playing = on;
        if (on) this.game.anims.resumeAll();
        else this.game.anims.pauseAll();
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.generation++;
        this.clearFigures();
        for (const pending of this.managers.values()) void pending.then(manager => manager?.destroy());
        this.managers.clear();
        this.game.destroy(true);
    }

    // ------------------------------------------------------------ internals

    private managerFor(species: string, variantId: string | null): Promise<PokemonSpriteManager | null> {
        const key = managerKey(species, variantId);
        let pending = this.managers.get(key);
        if (!pending) {
            pending = (async () => {
                const manager = new PokemonSpriteManager(this.scene, species, {
                    resolveUrl: this.options.resolveUrl,
                    animations: [...COSMETIC_ANIMATIONS],
                });
                try {
                    await manager.loadStandalone(variantId ? { variantId } : undefined);
                } catch {
                    /* no manifest: reported by the caller */
                }
                if (this.destroyed || !manager.getManifest()) {
                    manager.destroy();
                    this.managers.delete(key);
                    return null;
                }
                return manager;
            })();
            this.managers.set(key, pending);
        }
        return pending;
    }

    /** Free the managers no cell draws with any more, after the new figures hold theirs. */
    private evictManagers(keep: ReadonlySet<ManagerKey>): void {
        for (const [key, pending] of this.managers) {
            if (keep.has(key)) continue;
            this.managers.delete(key);
            void pending.then(manager => manager?.destroy());
        }
    }

    private buildFigure(cell: CosmeticStageCell, manager: PokemonSpriteManager): Figure {
        const driver = new PMDAnimationDriver(this.scene, manager, cell.species);
        const scale = cell.zoom === 'one' ? 1 : fitZoom(manager.getFrameSize(cell.animation), cell);
        const cx = cell.x + cell.width / 2;
        // A little below the middle: the labels take the box's top.
        const cy = cell.y + cell.height / 2 + (cell.zoom === 'one' ? 2 : 4);
        const { sprite, shadow } = driver.initSprites(cx, cy);
        sprite.setScale(scale);
        shadow.setScale(scale);
        driver.playNamed(cell.animation, cell.direction);
        // `PMDAnimationDriver.mountAccessories`, with the definitions given.
        const rig = cell.cosmetics.length > 0
            ? new PokemonAccessoryRig(this.scene, sprite, [...cell.cosmetics],
                (animation, texture) => manager.getFrameOffsetData(animation, texture))
            : null;
        return { cell, manager, body: sprite, shadow, rig, scale };
    }

    private clearFigures(): void {
        for (const figure of this.figures) {
            figure.rig?.destroy();
            figure.body.destroy();
            figure.shadow.destroy();
        }
        this.figures = [];
        for (const label of this.labels) label.destroy();
        this.labels = [];
        this.overlay.clear();
        this.ground.clear();
    }

    private drawGround(layout: CosmeticStageLayout): void {
        const g = this.ground;
        g.clear();
        for (const cell of layout.cells) {
            g.fillStyle(COSMETIC_GROUND_COLORS[cell.ground], 1).fillRect(cell.x, cell.y, cell.width, cell.height);
            if (cell.selected && cell.zoom === 'fit') {
                g.lineStyle(2, SELECTED_COLOR, 1).strokeRect(cell.x + 1, cell.y + 1, cell.width - 2, cell.height - 2);
            }
            const color = COSMETIC_LABEL_COLORS[cell.ground];
            if (cell.rowLabel) this.label(cell.x + 3, cell.y + 2, cell.rowLabel, color, 0);
            if (cell.columnLabel) this.label(cell.x + 3, cell.y + cell.height - 2, cell.columnLabel, color, 1);
        }
    }

    private label(x: number, y: number, text: string, color: string, originY: number): void {
        this.labels.push(
            this.scene.add
                .text(x, y, text, { fontFamily: 'monospace', fontSize: '10px', color, resolution: 2 })
                .setOrigin(0, originY)
                .setDepth(500),
        );
    }

    private onTick(time: number): void {
        if (this.anchors) this.drawAnchors();
        if (time - this.lastReportAt < REPORT_MS) return;
        this.lastReportAt = time;
        const reports = this.figures.map(figure => this.reportOf(figure));
        const key = JSON.stringify(reports);
        if (key === this.lastReport) return;
        this.lastReport = key;
        this.options.onReport(reports);
    }

    /** The displayed frame's offsets, as the rig reads them. */
    private frameOf(figure: Figure) {
        const body = figure.body;
        if (!body.texture || !body.frame) return null;
        const frame = accessoryFrame(body.frame.name);
        if (!frame) return null;
        return { frame, offsets: figure.manager.getFrameOffsetData(frame.animation, body.texture.key) };
    }

    private piecesOf(figure: Figure): CosmeticPieceReport[] {
        const read = this.frameOf(figure);
        const images = figure.rig?.images ?? [];
        return figure.cell.cosmetics.map((def: AccessoryDefinition, i) => {
            const point = read ? anchorPoint(offsetFrameFor(read.offsets, read.frame), def.anchor) : null;
            // The rig's own seats (`cosmetic-fit.ts`), so the report says where the piece is drawn.
            const pose = read ? resolveAccessoryPose(def, read.frame, read.offsets, cosmeticFitFor(figure.body.texture.key)) : null;
            return {
                id: def.id,
                slot: def.slot,
                visible: !!images[i]?.visible,
                anchor: point ? { x: point.x, y: point.y } : null,
                at: pose ? { x: pose.x, y: pose.y } : null,
            };
        });
    }

    private reportOf(figure: Figure): CosmeticCellReport {
        const { cell, body } = figure;
        return {
            key: cell.key,
            column: cell.column,
            direction: cell.direction,
            animation: cell.animation,
            zoom: cell.zoom,
            rendered: !!body.frame && !!accessoryFrame(body.frame.name),
            scale: figure.scale,
            pieces: this.piecesOf(figure),
        };
    }

    /** Each worn piece's dot (magenta cross), where its pivot lands (cyan), and the line between. */
    private drawAnchors(): void {
        const g = this.overlay;
        g.clear();
        for (const figure of this.figures) {
            if (figure.cell.zoom !== 'fit') continue;
            for (const piece of this.piecesOf(figure)) {
                if (!piece.anchor) continue;
                const a = frameToWorld(figure.body, piece.anchor, { x: 0, y: 0 });
                const arm = Math.max(2, figure.scale);
                g.lineStyle(1, ANCHOR_COLOR, 1);
                g.lineBetween(a.x - arm, a.y, a.x + arm, a.y);
                g.lineBetween(a.x, a.y - arm, a.x, a.y + arm);
                if (!piece.at) continue;
                const p = frameToWorld(figure.body, piece.at, this.point);
                g.lineStyle(1, PIVOT_COLOR, 0.8).lineBetween(a.x, a.y, p.x, p.y);
                g.fillStyle(PIVOT_COLOR, 1).fillRect(p.x - 1, p.y - 1, 2, 2);
            }
        }
    }
}

function managerKey(species: string, variantId: string | null): ManagerKey {
    return `${species}|${variantId ?? ''}`;
}

/** Boot the preview's own game into `options.parent` and resolve once its scene is up. */
export async function createCosmeticsPreviewStage(options: CosmeticsPreviewStageOptions): Promise<CosmeticsPreviewStage> {
    const scene = new CosmeticsPreviewScene();
    const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: options.parent,
        width: 768,
        height: 400,
        backgroundColor: '#11151f',
        banner: false,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: false, touch: false, gamepad: false },
        // preserveDrawingBuffer: the canvas can be read back whole (the e2e's
        // picture of all eight facings); a dev tool can afford the copy.
        render: { antialias: false, pixelArt: true, roundPixels: true, preserveDrawingBuffer: true },
        scene: [scene],
    });
    provideSpriteFallback(game, {
        resolveUrl: options.resolveUrl,
        report: fault => console.warn(`[CosmeticsPreview] fallback: ${fault.species} (${fault.variant}) ${fault.reason}`),
    });
    // The measured seats, before the first figure: what the owner reviews is what players get.
    await Promise.all([
        scene.ready,
        loadCosmeticFit().catch(error => console.warn('[CosmeticsPreview] no cosmetic fit table; default seats', error)),
    ]);
    return new PhaserCosmeticsPreviewStage(game, scene, options);
}
