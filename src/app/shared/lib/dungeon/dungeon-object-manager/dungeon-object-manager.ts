// dungeon-object-manager.ts
import { Scene } from 'phaser';
import { DungeonConfig } from '../../../config/dungeon.config';
import {
    OBJECT_CONFIGS,
    ObjectConfig,
    ObjectFrameType,
} from '../../../types/dungeon-object-types';

export interface DungeonObjectConfig {
    name: string;
    texture: string;
    frame?: string;
    blockItem?: boolean;
    isPassage?: boolean;
    animation?: {
        frames: string[];
        frameRate: number;
        repeat: number;
    };
}

export class DungeonObjectManager {
    private objects: Map<string, Phaser.GameObjects.Sprite> = new Map();

    constructor(
        private scene: Scene,
        private tileSize: number = DungeonConfig.TILE.TILE_SIZE,
    ) {}

    createObjectFromConfig(
        x: number,
        y: number,
        objectKey: string,
    ): Phaser.GameObjects.Sprite | null {
        const config = OBJECT_CONFIGS[objectKey];
        if (!config) {
            console.warn(`No configuration found for object: ${objectKey}`);
            return null;
        }

        // Calculate world position (center of tile)
        const worldX = (x + 0.5) * this.tileSize;
        const worldY = (y + 0.5) * this.tileSize;

        let sprite: Phaser.GameObjects.Sprite;

        switch (config.frameType) {
            case ObjectFrameType.Single:
                sprite = this.createSingleFrameObject(worldX, worldY, config);
                break;

            case ObjectFrameType.MultiFrame:
                sprite = this.createAnimatedObject(worldX, worldY, config);
                break;

            case ObjectFrameType.Directional:
                sprite = this.createDirectionalObject(worldX, worldY, config);
                break;

            default:
                console.warn(`Unknown frame type for object: ${objectKey}`);
                return null;
        }

        // Store reference and basic setup
        this.objects.set(`${x},${y}`, sprite);
        sprite.setDepth(0); // Below player
        sprite.setOrigin(0.5);

        // Apply any offsets
        if (config.offsetX) sprite.x += config.offsetX;
        if (config.offsetY) sprite.y += config.offsetY;

        return sprite;
    }

    private createSingleFrameObject(
        worldX: number,
        worldY: number,
        config: ObjectConfig,
    ): Phaser.GameObjects.Sprite {
        return this.scene.add.sprite(worldX, worldY, config.baseTexture);
    }

    private createAnimatedObject(
        worldX: number,
        worldY: number,
        config: ObjectConfig,
    ): Phaser.GameObjects.Sprite {
        const sprite = this.scene.add.sprite(
            worldX,
            worldY,
            config.baseTexture,
        );

        // Create animation if not exists
        const animKey = `${config.name}_anim`;
        if (!this.scene.anims.exists(animKey)) {
            this.scene.anims.create({
                key: animKey,
                frames: this.scene.anims.generateFrameNumbers(
                    config.baseTexture,
                    {
                        start: 0,
                        end: (config.frameCount || 1) - 1,
                    },
                ),
                frameRate: 1000 / (config.frameTime || 200),
                repeat: -1,
            });
        }

        sprite.play(animKey);
        return sprite;
    }

    private createDirectionalObject(
        worldX: number,
        worldY: number,
        config: ObjectConfig,
    ): Phaser.GameObjects.Sprite {
        const sprite = this.scene.add.sprite(
            worldX,
            worldY,
            config.baseTexture,
        );

        // For now just show first direction frame
        // Later we can add direction handling
        sprite.setFrame(0);

        return sprite;
    }

    // Place specific object types
    placeStairs(
        x: number,
        y: number,
        direction: 'up' | 'down' = 'down',
    ): Phaser.GameObjects.Sprite | null {
        return this.createObjectFromConfig(x, y, `stairs_${direction}`);
    }

    removeObject(x: number, y: number) {
        const key = `${x},${y}`;
        const object = this.objects.get(key);
        if (object) {
            object.destroy();
            this.objects.delete(key);
        }
    }

    clear() {
        this.objects.forEach(object => object.destroy());
        this.objects.clear();
    }

    destroy() {
        this.clear();
    }

    createObject(
        x: number,
        y: number,
        config: DungeonObjectConfig,
    ): Phaser.GameObjects.Sprite {
        // Convert grid coordinates to world coordinates
        const worldX = (x + 0.5) * this.tileSize;
        const worldY = (y + 0.5) * this.tileSize;

        // Create the sprite
        const sprite = this.scene.add.sprite(
            worldX,
            worldY,
            config.texture,
            config.frame,
        );

        // Set standard properties
        sprite.setDepth(0); // Above floor tiles
        sprite.setOrigin(0.5);

        // Handle animations if specified
        if (config.animation) {
            const animKey = `${config.name}_${x}_${y}`;

            if (!this.scene.anims.exists(animKey)) {
                this.scene.anims.create({
                    key: animKey,
                    frames: config.animation.frames.map(frame => ({
                        key: config.texture,
                        frame,
                    })),
                    frameRate: config.animation.frameRate,
                    repeat: config.animation.repeat,
                });
            }

            sprite.play(animKey);
        }

        // Store reference
        this.objects.set(`${x},${y}`, sprite);

        return sprite;
    }
}
