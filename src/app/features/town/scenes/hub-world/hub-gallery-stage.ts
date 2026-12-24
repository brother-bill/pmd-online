import Phaser from 'phaser';
import { EventBus } from '../../../../shared/events';
import { AppEvents } from '../../../../shared/events';
import { tileToWorld, worldToTile } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { HUB_STATION_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { SUBSTITUTE_SPRITE_ID } from '../../../../shared/lib/sprites/substitute-doll';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { EFFECT_DEPTH_OVER } from '../../../dungeon/lib/particle/particle-loader.service';
import type { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { GALLERY_SHEET_CATEGORY } from '../../../../shared/lib/gallery/asset-gallery';
import type { GalleryPlayRequest, GalleryStage } from '../../../dev-tools/services/gallery/asset-gallery.service';
import type { AssetService } from '../../../../core/services/asset.service';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The square's asset-gallery preview stage (design doc 30 §4, ticket A4).
 *
 * A cleared patch beside the leader with a target dummy on it, so the owner
 * judges a badge, a burst or a beam **at game scale against a real sprite**
 * rather than as a 24px `<img>` in a table. Every kind plays here:
 * `particle/` and `beam/` by emitting the same `AppEvents.PLAY_PARTICLE` /
 * `PLAY_BEAM` the dungeon's combat path emits — the hub subscribes to both,
 * so the gallery exercises the shipping code rather than a parallel one —
 * and the flat sheet categories (`icon/`, `objects/`, `bg/`) plus `item/`
 * directly, because no event carries them.
 *
 * ## Geometry
 *
 * Everything is anchored to the leader, because the stage has to be on
 * screen and the hub camera follows the leader at the town zoom, 3 (640×360
 * world px visible at 1080p, of a much larger town). It is placed to the RIGHT: the F3 panel is
 * a fixed column down the left of the viewport, the leader sits at the screen
 * centre, and a 6-tile line starting two tiles right of them ends well inside
 * the right edge at that zoom. A stage placed at fixed town coordinates would
 * be off-screen the moment the owner walked anywhere.
 *
 * Nothing here throws. The gallery is debug surface over a live square, and a
 * preview that cannot load is a row that goes red in the list — never a page
 * error on the scene the owner is still standing in.
 */

/**
 * Stage geometry and playback bounds. Tiles, not pixels: the beam layout is
 * expressed in grid tiles (`beamLayout` converts with `tileToWorld`), so the
 * patch has to agree with it in the same units or the line would not sit on
 * the cleared ground.
 */
export const GALLERY_STAGE = {
    /** Tiles right of the leader where the stage's source tile sits. */
    offsetTiles: 2,
    /** The beam line, doc 30 §4: Tail → Body → Head over six tiles. */
    lineTiles: 6,
    /** Cleared ground around the line, in tiles. */
    padTiles: 1,
    /** Cleared ground above and below the line, in tiles. */
    halfHeightTiles: 1.5,
    /**
     * How long a LOOPING preview is held before it removes itself. Long
     * enough to watch a 33-frame `Yawn` cycle twice at the slowest rate the
     * slider offers, short enough that a forgotten preview does not sit on
     * the square forever.
     */
    holdMs: 8000,
    /**
     * Under the sprites (10) and the effect layers (9.5/10.5) so the patch
     * backs them, over the painting (0) so it reads as cleared ground.
     */
    patchDepth: 9.4,
} as const;

/** The Substitute doll — the game's own stand-in, and already a hub preload. */
const DUMMY_DEX = SUBSTITUTE_SPRITE_ID;

/** Source and target tiles of the stage, given where the leader stands. */
export function galleryStageTiles(
    leaderWorldX: number,
    leaderWorldY: number,
): { from: GridPosition; to: GridPosition } {
    const from = {
        x: worldToTile(leaderWorldX) + GALLERY_STAGE.offsetTiles,
        y: worldToTile(leaderWorldY),
    };
    return { from, to: { x: from.x + GALLERY_STAGE.lineTiles, y: from.y } };
}

/** The cleared patch's world-space box, in Phaser's centre-origin terms. */
export function galleryPatchRect(
    from: GridPosition,
    to: GridPosition,
): { x: number; y: number; width: number; height: number } {
    const tile = DungeonConfig.TILE.TILE_SIZE;
    const left = tileToWorld(from.x) - (0.5 + GALLERY_STAGE.padTiles) * tile;
    const right = tileToWorld(to.x) + (0.5 + GALLERY_STAGE.padTiles) * tile;
    const height = GALLERY_STAGE.halfHeightTiles * 2 * tile;
    return {
        x: (left + right) / 2,
        y: tileToWorld(from.y),
        width: right - left,
        height,
    };
}

/** What the stage needs from the scene that owns it. */
export interface GalleryStageDeps {
    particles: ParticleLoaderService;
    sheets: SheetLoaderService;
    pokemon: PokemonLoaderService;
    assets: AssetService;
    /** The walking leader — the "play at leader" anchor. Absent mid-teardown. */
    leader: () => Phaser.GameObjects.Sprite | undefined;
}

export class HubGalleryStage implements GalleryStage {
    /** The cleared ground + its line marker + the dummy's two sprites. */
    private furniture: Phaser.GameObjects.GameObject[] = [];
    /** Sprites the CURRENT preview owns (sheet kinds and items only). */
    private preview: Phaser.GameObjects.GameObject[] = [];
    private holdTimer: Phaser.Time.TimerEvent | null = null;
    /** Tiles the furniture was last built for — rebuilt when the leader moves. */
    private anchor: GridPosition | null = null;
    /** The dummy's driver; null until it loads, and after every stage move. */
    private dummyDriver: PMDAnimationDriver | null = null;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly deps: GalleryStageDeps,
    ) {}

    async play(request: GalleryPlayRequest): Promise<boolean> {
        if (!this.scene.scene.isActive()) return false;
        this.clearPreview();
        const tiles = this.ensureFurniture();
        await this.ensureDummy(tiles.from);
        if (!this.scene.scene.isActive()) return false;

        const anchor = this.anchorWorld(request, tiles.from);
        switch (request.kind) {
            case 'particles':
                return this.playParticle(request, anchor);
            case 'beams':
                return this.playBeam(request, tiles);
            case 'items':
                return this.playItem(request, anchor);
            default:
                return this.playSheet(request, anchor);
        }
    }

    clear(): void {
        this.clearPreview();
        for (const object of this.furniture) object.destroy();
        this.furniture = [];
        this.anchor = null;
        this.dummyDriver = null;
    }

    // ─── the stage itself ───

    /**
     * Build (or move) the cleared patch. Rebuilt whenever the leader has
     * walked to another tile, so the stage follows them around the square
     * instead of being left behind the first preview's worth of steps.
     */
    private ensureFurniture(): { from: GridPosition; to: GridPosition } {
        const leader = this.deps.leader();
        const tiles = galleryStageTiles(leader?.x ?? 0, leader?.y ?? 0);
        if (this.anchor && this.anchor.x === tiles.from.x && this.anchor.y === tiles.from.y) {
            return tiles;
        }
        for (const object of this.furniture) object.destroy();
        this.furniture = [];
        this.anchor = { ...tiles.from };

        const rect = galleryPatchRect(tiles.from, tiles.to);
        const patch = this.scene.add
            .rectangle(rect.x, rect.y, rect.width, rect.height, 0x0a0e1a, 0.88)
            .setStrokeStyle(1, 0xffd76a, 0.7)
            .setDepth(GALLERY_STAGE.patchDepth);
        // The beam line itself, drawn faintly: "six tiles" is a claim the
        // owner is judging a Body's tiling against, so it is visible.
        const line = this.scene.add
            .rectangle(
                (tileToWorld(tiles.from.x) + tileToWorld(tiles.to.x)) / 2,
                tileToWorld(tiles.from.y),
                tileToWorld(tiles.to.x) - tileToWorld(tiles.from.x),
                1,
                0xffd76a,
                0.35,
            )
            .setDepth(GALLERY_STAGE.patchDepth + 0.01);
        this.furniture.push(patch, line);
        this.dummyDriver = null;
        return tiles;
    }

    /**
     * The target dummy: a Substitute standing on the source tile, so a badge
     * or a burst is judged against a sprite of the size it will really sit
     * over. Failure is silent — the patch alone still shows the art.
     */
    private async ensureDummy(at: GridPosition): Promise<void> {
        if (this.dummyDriver) return;
        try {
            const manager = await this.deps.pokemon.loadPokemon(
                this.scene,
                DUMMY_DEX,
                'Substitute',
                // It is a dummy: it stands there and gets measured against.
                { animations: HUB_STATION_ANIMATIONS },
            );
            if (!manager || !this.scene.scene.isActive() || this.dummyDriver) return;
            const driver = new PMDAnimationDriver(this.scene, manager);
            const sprites = driver.initSprites(tileToWorld(at.x), tileToWorld(at.y));
            driver.ensureAnimations();
            driver.setIdle('down');
            this.dummyDriver = driver;
            this.furniture.push(sprites.sprite, sprites.shadow);
        } catch {
            /* the dummy is scale reference, not the preview */
        }
    }

    /** Where this preview plays: the leader, or the stage's dummy tile. */
    private anchorWorld(request: GalleryPlayRequest, from: GridPosition): { x: number; y: number } {
        const leader = this.deps.leader();
        if (request.atLeader && leader) return { x: leader.x, y: leader.y };
        return { x: tileToWorld(from.x), y: tileToWorld(from.y) };
    }

    // ─── the five play paths ───

    /**
     * Pre-load, THEN emit. The event path is the point (it is the same one
     * combat uses, and `__pmdTestApi.particleLog` sees it), but it is
     * fire-and-forget by design and cannot report a 404 back — so the answer
     * the gallery shows comes from loading the atlas here first.
     */
    private async playParticle(
        request: GalleryPlayRequest,
        at: { x: number; y: number },
    ): Promise<boolean> {
        const resolved = this.deps.particles.resolveParticleKey(request.key);
        if (!resolved) return false;
        if (!(await this.deps.particles.ensureLoadedSafe(this.scene, resolved))) return false;
        if (!this.scene.scene.isActive()) return false;
        EventBus.emit(AppEvents.PLAY_PARTICLE, {
            key: resolved,
            mode: request.loop ? 'for' : 'once',
            durationMs: GALLERY_STAGE.holdMs,
            worldX: at.x,
            worldY: at.y,
        });
        return true;
    }

    private async playBeam(
        request: GalleryPlayRequest,
        tiles: { from: GridPosition; to: GridPosition },
    ): Promise<boolean> {
        const layers = this.deps.sheets.beamLayers(request.key);
        if (layers.length === 0) return false;
        const loaded = await Promise.all(
            layers.map(layer =>
                this.deps.sheets.ensureLoaded(this.scene, 'beam', layer.sheet.key, request.fps),
            ),
        );
        if (!loaded.some(Boolean) || !this.scene.scene.isActive()) return false;
        // "At leader" moves the SOURCE tile onto the leader and keeps the
        // line's length and direction, so the beam still reads as a beam.
        const leader = this.deps.leader();
        const from =
            request.atLeader && leader
                ? { x: worldToTile(leader.x), y: worldToTile(leader.y) }
                : tiles.from;
        EventBus.emit(AppEvents.PLAY_BEAM, {
            key: request.key,
            from,
            to: { x: from.x + GALLERY_STAGE.lineTiles, y: from.y },
            fps: request.fps,
            holdMs: request.loop ? GALLERY_STAGE.holdMs : 0,
        });
        return true;
    }

    /** `icon/`, `objects/`, `bg/` — one atlas, one sprite, the chosen rate. */
    private async playSheet(
        request: GalleryPlayRequest,
        at: { x: number; y: number },
    ): Promise<boolean> {
        const category = GALLERY_SHEET_CATEGORY[request.kind];
        if (!category) return false;
        const repeat = request.loop ? -1 : 0;
        const ok = await this.deps.sheets.ensureLoaded(
            this.scene,
            category,
            request.key,
            request.fps,
            repeat,
        );
        if (!ok || !this.scene.scene.isActive()) return false;

        const anim = this.deps.sheets.resolveAnim(
            this.scene,
            category,
            request.key,
            'down',
            request.fps,
            repeat,
        );
        const sprite = this.scene.add
            .sprite(at.x, at.y, this.deps.sheets.textureKey(category, request.key))
            .setOrigin(0.5, 0.5)
            .setDepth(EFFECT_DEPTH_OVER);
        this.preview.push(sprite);
        if (anim) sprite.anims.play({ key: anim, repeat, frameRate: request.fps });
        this.scheduleClear(request.loop);
        return true;
    }

    /** `item/` — a flat PNG, so there is nothing to animate, only to size. */
    private async playItem(
        request: GalleryPlayRequest,
        at: { x: number; y: number },
    ): Promise<boolean> {
        const texture = `gallery:item:${request.key}`;
        if (!this.scene.textures.exists(texture)) {
            const url = this.deps.assets.getAssetUrl(`item/${request.key}.png`);
            await new Promise<void>(resolve => {
                this.scene.load.image(texture, url);
                this.scene.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
                this.scene.load.once(Phaser.Loader.Events.FILE_LOAD_ERROR, () => resolve());
                this.scene.load.start();
            });
        }
        if (!this.scene.textures.exists(texture) || !this.scene.scene.isActive()) return false;
        this.preview.push(
            this.scene.add
                .image(at.x, at.y, texture)
                .setOrigin(0.5, 0.5)
                .setDepth(EFFECT_DEPTH_OVER),
        );
        this.scheduleClear(true);
        return true;
    }

    // ─── teardown ───

    /**
     * A looping preview is held for `holdMs` and then removed; a one-shot is
     * left on its last frame until the next selection. Neither is left to the
     * animation's own completion event: a still item has no animation to
     * complete, and a `repeat: -1` sheet never fires one.
     */
    private scheduleClear(loop: boolean): void {
        if (!loop) return;
        this.holdTimer = this.scene.time.addEvent({
            delay: GALLERY_STAGE.holdMs,
            callback: () => this.clearPreview(),
            loop: false,
        });
    }

    private clearPreview(): void {
        this.holdTimer?.remove(false);
        this.holdTimer = null;
        for (const object of this.preview) object.destroy();
        this.preview = [];
    }
}
