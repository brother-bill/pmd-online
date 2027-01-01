import type { Scene } from 'phaser';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { ItemConfig } from '../../../../shared/types/dungeon-item-types';
import { ITEM_CONFIGS, itemConfigOf } from '../../../../shared/types/dungeon-item-types';
import { AssetService } from '../../../../core/services/asset.service';
import { LoggerService } from '../../../../core/services/logger/logger.service';
import { addReadableWorldText } from '../../../../shared/lib/canvas-text/screen-text-size';
import { BALANCE } from '../../../../shared/config/balance.config';
import { capQueuedFileTimeouts } from '../../../../core/boot/boot-file-retry';
import { inject } from '@angular/core';
import { type FloorItemArt, floorItemArt, ownArtImage } from './floor-item-art';

export interface PlacedItem {
    sprite: Phaser.GameObjects.Sprite;
    /** The tile state's `itemKey` this sprite draws. */
    itemKey: string;
    config: ItemConfig;
    count: number;
    /** Stack-count label — owned by the item, destroyed with it. */
    countText?: Phaser.GameObjects.Text;
    /**
     * The piece's own art this item is waiting for, while it shows its
     * `item/` stand-in (`floor-item-art.ts`). Cleared once it settles.
     */
    awaitingArt?: FloorItemArt;
}

export class DungeonItemManager {
    private items = new Map<string, PlacedItem>();

    private assetService = inject(AssetService);
    private readonly logger = inject(LoggerService);
    /** Own-art keys queued on the loader and not yet settled. */
    private readonly pendingArt = new Set<string>();
    /** Own-art keys that failed (a 404, a timeout): the stand-in stays, and is not asked again. */
    private readonly failedArt = new Set<string>();

    constructor(private scene: Scene, private tileSize: number = DungeonConfig.TILE.TILE_SIZE) {}

    preloadItemTextures() {
        Object.values(ITEM_CONFIGS).forEach(config => {
            if (!config.texture) return;
            this.logger.debug('[Items] queued', config.texture, this.getItemTexturePath(config));
            // Use the class method instead of the standalone function
            const texturePath = this.getItemTexturePath(config);
            this.scene.load.image(config.texture, texturePath);
        });
    }
    getItemTexturePath(config: ItemConfig): string {
        return this.assetService.getAssetUrl(`item/${config.texture}.png`);
    }

    /**
     * Load every item sprite, and the own art of each item in
     * `floorItemKeys` (the floor about to be drawn), in one bounded pass.
     * Own art is loaded only for what lies on a floor: there are ~250
     * furniture rows, and a floor holds one or two of them at most.
     */
    async ensureItemTexturesLoaded(floorItemKeys: Iterable<string> = []): Promise<void> {
        // Find any item textures that aren't in the Texture Manager yet
        const missing = Object.values(ITEM_CONFIGS).filter(
            cfg => cfg.texture && !this.scene.textures.exists(cfg.texture),
        );
        const arts = new Map<string, FloorItemArt>();
        for (const itemKey of floorItemKeys) {
            const art = floorItemArt(itemKey);
            if (art && this.wantsArt(art)) arts.set(art.key, art);
        }

        if (missing.length === 0 && arts.size === 0) return;

        if (missing.length > 0) {
            // Debug: see which ones we were missing
            console.warn(
                '[Items] Missing textures at ensure time:',
                missing.map(m => m.texture),
            );
        }

        // Queue the missing files (idempotent)
        for (const cfg of missing) {
            this.scene.load.image(cfg.texture, this.getItemTexturePath(cfg));
        }
        // Queued before the pass's own COMPLETE listener below, so each art
        // has settled by the time this resolves and the floor is drawn.
        for (const art of arts.values()) this.requestArt(art, false);

        // A mid-scene pass gets no request bound from Phaser (`timeout: 0`),
        // unlike the scene's preload (`BaseScene.preload`), so cap it here:
        // a hung request would otherwise hold the floor build for good.
        capQueuedFileTimeouts(this.scene.load.list, BALANCE.sceneLoading.fileTimeoutMs);

        // Start a mini pass and wait for it to END, not to succeed. Phaser
        // emits COMPLETE after every file has settled, failures included,
        // and an icon that still fails is drawn as the missing texture. This
        // used to reject on the first `loaderror`, and the rejection left
        // `buildDungeon` half done: no leader, no turn system, a floor the
        // player could not move on (iOS audit, docs/ios-compat-audit.md F1).
        await new Promise<void>(res => {
            this.scene.load.once('complete', () => res());
            this.scene.load.start();
        });
    }

    /**
     * Make the drawn items the floor's live items, `itemLocations` being
     * `DungeonStateManager.getItemLocations()`: a sprite whose tile no longer
     * holds that item (taken, claimed, swapped, a new floor) goes, with its
     * count label, and a live item with no sprite gets one. A sprite already
     * drawing its tile's item, at its count, stays as it is.
     *
     * This is a diff, not a clear-and-redraw, so it is cheap enough to run
     * after every item change; a floor build that has just loaded new art
     * calls `clear()` first to redraw everything with it.
     */
    renderItems(
        itemLocations: readonly {
            x: number;
            y: number;
            itemKey: string;
            count: number;
        }[],
    ) {
        const wanted = new Map<string, (typeof itemLocations)[number]>();
        for (const loc of itemLocations) wanted.set(`${loc.x},${loc.y}`, loc);
        for (const [key, item] of this.items) {
            const loc = wanted.get(key);
            if (loc && this.stillDraws(item, loc.itemKey, loc.count)) {
                wanted.delete(key);
                continue;
            }
            this.destroyPlaced(item);
            this.items.delete(key);
        }
        for (const loc of wanted.values()) {
            this.placeItem(loc.x, loc.y, loc.itemKey, loc.count);
        }
    }

    /** Whether `item`'s sprite (and label) still draw `itemKey` × `count`. */
    private stillDraws(item: PlacedItem, itemKey: string, count: number): boolean {
        if (!item.sprite.active || item.itemKey !== itemKey || item.count !== count) return false;
        if (count > 1 && item.config.stackable) return item.countText?.active === true;
        return true;
    }

    private destroyPlaced(item: PlacedItem): void {
        item.sprite.destroy();
        item.countText?.destroy();
    }

    private placeItem(x: number, y: number, itemKey: string, count = 1): PlacedItem | null {
        const config = itemConfigOf(itemKey);
        if (!config) {
            console.warn(`No configuration found for item: ${itemKey}`);
            return null;
        }

        // One item per tile, as in the tile state: whatever was drawn here
        // goes first. Overwriting the map entry instead left the old sprite
        // on screen with nothing holding it, so nothing could take it down.
        this.removeItem(x, y);

        const worldX = (x + 0.5) * this.tileSize;
        const worldY = (y + 0.5) * this.tileSize;

        // With no item sprite at all (`ItemDef.texture` empty) Phaser would draw its
        // transparent default, and nobody could see what lies there.
        const sprite = this.scene.add.sprite(worldX, worldY, config.texture || '__MISSING');

        const scale = 1;
        sprite.setScale(scale);
        sprite.setDepth(0);
        sprite.setOrigin(0.5);

        const placedItem: PlacedItem = {
            sprite,
            itemKey,
            config,
            count,
        };
        // Held from the moment it exists: a throw in the art or label work
        // below must not leave a sprite nothing can take down.
        const key = `${x},${y}`;
        this.items.set(key, placedItem);

        // A furniture piece shows its own art, as the bag does. Not loaded
        // yet (an item dropped mid-floor): the stand-in shows until it is.
        const art = floorItemArt(itemKey);
        if (art && !this.failedArt.has(art.key)) {
            if (this.scene.textures.exists(art.key)) {
                this.showArt(placedItem, art);
            } else {
                placedItem.awaitingArt = art;
                this.requestArt(art, true);
            }
        }

        if (count > 1 && config.stackable) {
            this.updateStackDisplay(placedItem);
        }

        return placedItem;
    }

    private wantsArt(art: FloorItemArt): boolean {
        return !this.scene.textures.exists(art.key) && !this.failedArt.has(art.key) && !this.pendingArt.has(art.key);
    }

    private showArt(item: PlacedItem, art: FloorItemArt): void {
        const image = ownArtImage(this.scene, art);
        item.sprite.setTexture(image.key, image.frame).setScale(image.scale);
    }

    /**
     * Queue one piece's own art. `start` begins a pass when the loader is
     * idle (a mid-floor drop); a floor build leaves that to its own pass.
     * Whatever settles it (the file, its error, or the pass ending without
     * either) settles it once, and every item waiting on it is redrawn.
     */
    private requestArt(art: FloorItemArt, start: boolean): void {
        if (!this.wantsArt(art)) return;
        const load = this.scene.load;
        if (!load) return;
        this.pendingArt.add(art.key);
        const fileEvent = `filecomplete-image-${art.key}`;
        const settle = (): void => {
            if (!this.pendingArt.delete(art.key)) return;
            load.off(fileEvent, settle);
            load.off('loaderror', onError);
            load.off('complete', settle);
            const ok = this.scene.textures.exists(art.key);
            if (!ok) this.failedArt.add(art.key);
            for (const item of this.items.values()) {
                if (item.awaitingArt?.key !== art.key) continue;
                item.awaitingArt = undefined;
                if (ok && item.sprite.active) this.showArt(item, art);
            }
        };
        // `loaderror` is per loader, not per file: another file's 404 is not ours.
        const onError = (file?: { key?: string }): void => {
            if (file?.key === art.key) settle();
        };
        load.once(fileEvent, settle);
        load.on('loaderror', onError);
        load.once('complete', settle);
        load.image(art.key, this.assetService.getAssetUrl(art.path));
        if (!start) return;
        capQueuedFileTimeouts(load.list, BALANCE.sceneLoading.fileTimeoutMs);
        if (!load.isLoading()) load.start();
    }

    private updateStackDisplay(item: PlacedItem) {
        // Held to the readable floor at whatever zoom the camera is at, down
        // to the wheel's most zoomed-out (screen-text-size.ts).
        const countText = addReadableWorldText(
            this.scene,
            this.scene.cameras?.main?.zoom ?? BALANCE.dungeonZoom.base,
            item.sprite.x + 8,
            item.sprite.y + 8,
            item.count.toString(),
            12,
            {
                color: '#ffffff',
                stroke: '#000000',
                // 2px at the old 12px font, in the 16px raster grid.
                strokeThickness: 3,
            },
        );
        // Track it on the item at once — an untracked label survived the
        // pickup (sprite vanished, the number stayed floating on the tile)
        item.countText = countText;
        countText.setOrigin(0.5);
        countText.setDepth(item.sprite.depth + 1);
    }

    removeItem(x: number, y: number) {
        const key = `${x},${y}`;
        const item = this.items.get(key);
        if (item) {
            this.destroyPlaced(item);
            this.items.delete(key);
        }
    }

    clear() {
        this.items.forEach(item => this.destroyPlaced(item));
        this.items.clear();
    }

    destroy() {
        this.clear();
    }
}
