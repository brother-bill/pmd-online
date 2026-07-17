import type { Scene } from 'phaser';
import { DungeonConfig } from '../../../config/dungeon.config';
import type { ItemConfig } from '../../../types/dungeon-item-types';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { AssetService } from '../../../../core/services/asset.service';
import { addCrispText } from '../../canvas-text/canvas-text';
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

    constructor(private scene: Scene, private tileSize: number = DungeonConfig.TILE.TILE_SIZE) {}

    preloadItemTextures() {
        Object.values(ITEM_CONFIGS).forEach(config => {
            console.log('[Items] queued', config.texture, this.getItemTexturePath(config));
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

        // Start a mini pass and wait for completion
        await new Promise<void>((res, rej) => {
            this.scene.load.once('complete', res);
            this.scene.load.once('loaderror', rej);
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

        this.addFloatAnimation(sprite);

        return placedItem;
    }

    private updateStackDisplay(item: PlacedItem) {
        const countText = addCrispText(
            this.scene,
            item.sprite.x + 8,
            item.sprite.y + 8,
            item.count.toString(),
            {
                fontSize: '12px',
                color: '#ffffff',
                stroke: '#000000',
                strokeThickness: 2,
            },
        );
        countText.setOrigin(0.5);
        countText.setDepth(item.sprite.depth + 1);
        // Track it on the item — an untracked label survived the pickup
        // (sprite vanished, the number stayed floating on the tile)
        item.countText = countText;
    }

    private addFloatAnimation(_sprite: Phaser.GameObjects.Sprite) {
        // this.scene.tweens.add({
        //     targets: sprite,
        //     y: sprite.y - 2,
        //     duration: 1000,
        //     ease: 'Sine.easeInOut',
        //     yoyo: true,
        //     repeat: -1,
        // });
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

    getItemAt(x: number, y: number): PlacedItem | undefined {
        return this.items.get(`${x},${y}`);
    }
}
