import type { Scene } from 'phaser';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { ItemConfig } from '../../../../shared/types/dungeon-item-types';
import { ITEM_CONFIGS } from '../../../../shared/types/dungeon-item-types';
import { AssetService } from '../../../../core/services/asset.service';
import { LoggerService } from '../../../../core/services/logger/logger.service';
import { addReadableWorldText } from '../../../../shared/lib/canvas-text/screen-text-size';
import { BALANCE } from '../../../../shared/config/balance.config';
import { capQueuedFileTimeouts } from '../../../../core/boot/boot-file-retry';
import { inject } from '@angular/core';

export interface PlacedItem {
    sprite: Phaser.GameObjects.Sprite;
    config: ItemConfig;
    count: number;
    /** Stack-count label — owned by the item, destroyed with it. */
    countText?: Phaser.GameObjects.Text;
}

export class DungeonItemManager {
    private items = new Map<string, PlacedItem>();

    private assetService = inject(AssetService);
    private readonly logger = inject(LoggerService);

    constructor(private scene: Scene, private tileSize: number = DungeonConfig.TILE.TILE_SIZE) {}

    preloadItemTextures() {
        Object.values(ITEM_CONFIGS).forEach(config => {
            this.logger.debug('[Items] queued', config.texture, this.getItemTexturePath(config));
            // Use the class method instead of the standalone function
            const texturePath = this.getItemTexturePath(config);
            this.scene.load.image(config.texture, texturePath);
        });
    }
    getItemTexturePath(config: ItemConfig): string {
        return this.assetService.getAssetUrl(`item/${config.texture}.png`);
    }

    async ensureItemTexturesLoaded(): Promise<void> {
        // Find any item textures that aren't in the Texture Manager yet
        const missing = Object.values(ITEM_CONFIGS).filter(
            cfg => !this.scene.textures.exists(cfg.texture),
        );

        if (missing.length === 0) return;

        // Debug: see which ones we were missing
        console.warn(
            '[Items] Missing textures at ensure time:',
            missing.map(m => m.texture),
        );

        // Queue the missing files (idempotent)
        for (const cfg of missing) {
            this.scene.load.image(cfg.texture, this.getItemTexturePath(cfg));
        }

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

    // Place items based on state manager data
    renderItems(
        itemLocations: {
            x: number;
            y: number;
            itemKey: string;
            count: number;
        }[],
    ) {
        this.clear();
        itemLocations.forEach(loc => {
            this.placeItem(loc.x, loc.y, loc.itemKey, loc.count);
        });
    }

    private placeItem(x: number, y: number, itemKey: string, count = 1): PlacedItem | null {
        const config = ITEM_CONFIGS[itemKey];
        if (!config) {
            console.warn(`No configuration found for item: ${itemKey}`);
            return null;
        }

        const worldX = (x + 0.5) * this.tileSize;
        const worldY = (y + 0.5) * this.tileSize;

        const sprite = this.scene.add.sprite(worldX, worldY, config.texture);

        const scale = 1;
        sprite.setScale(scale);
        sprite.setDepth(0);
        sprite.setOrigin(0.5);

        const placedItem: PlacedItem = {
            sprite,
            config,
            count,
        };

        const key = `${x},${y}`;
        this.items.set(key, placedItem);

        if (count > 1 && config.stackable) {
            this.updateStackDisplay(placedItem);
        }

        return placedItem;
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
        countText.setOrigin(0.5);
        countText.setDepth(item.sprite.depth + 1);
        // Track it on the item — an untracked label survived the pickup
        // (sprite vanished, the number stayed floating on the tile)
        item.countText = countText;
    }

    removeItem(x: number, y: number) {
        const key = `${x},${y}`;
        const item = this.items.get(key);
        if (item) {
            item.sprite.destroy();
            item.countText?.destroy();
            this.items.delete(key);
        }
    }

    clear() {
        this.items.forEach(item => {
            item.sprite.destroy();
            item.countText?.destroy();
        });
        this.items.clear();
    }

    destroy() {
        this.clear();
    }
}
