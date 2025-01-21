import { DungeonConfig } from '../dungeon.config';
import { Scene } from 'phaser';

interface AnimationData {
    frames: string[];
    duration: number;
}

export class DungeonTileset {
    private readonly SECTIONS = ['wall', 'secondary', 'floor'] as const;
    private readonly animationMap = new Map<string, AnimationData>();
    private container: Phaser.GameObjects.Container;
    private animationsEnabled = true;

    public readonly variantMap = new Map<string, string[]>();

    constructor(
        private scene: Scene,
        public mapName: string,
        private tileSize: number,
    ) {
        this.container = scene.add.container();
        this.initializeTileData();
        this.setupAnimations();
    }

    private initializeTileData() {
        const texture = this.scene.textures.get(`${this.mapName}-atlas`);
        const frames = texture.getFrameNames();

        frames.forEach((frameName: string) => {
            // Match base tiles (non-animation frames)
            const baseMatch = frameName.match(
                /tileset_([a-zA-Z0-9_]+)_(\w+)_(\d+)$/,
            );
            if (baseMatch) {
                const [_, variant, section, index] = baseMatch;
                const key = `${section}_${index}`;
                const variants = this.variantMap.get(key) || [];
                if (!variants.includes(variant)) {
                    variants.push(variant);
                    this.variantMap.set(key, variants);
                }
                return;
            }

            // Match animation frames
            const animMatch = frameName.match(
                /tileset_([a-zA-Z0-9_]+)_frame\d+_(\d+)\.(\d+)_(\w+)_(\d+)$/,
            );
            if (animMatch) {
                const [_, variant, _sequence, duration, section, index] =
                    animMatch;
                const animKey = `${variant}_${section}_${index}`;

                if (!this.animationMap.has(animKey)) {
                    this.animationMap.set(animKey, {
                        frames: [],
                        duration: parseInt(duration),
                    });
                }

                const anim = this.animationMap.get(animKey)!;
                anim.frames.push(frameName);
                anim.frames.sort((a, b) => {
                    const seqA = parseInt(a.match(/_(\d+)\./)?.[1] || '0');
                    const seqB = parseInt(b.match(/_(\d+)\./)?.[1] || '0');
                    return seqA - seqB;
                });
            }
        });
        console.log('animationMap:', this.animationMap);
    }

    createTileSprite(
        worldX: number,
        worldY: number,
        section: string,
        tileIndex: number,
        variant: string,
    ): {
        base: Phaser.GameObjects.Image;
        animation?: Phaser.GameObjects.Sprite;
    } {
        const baseName = `tileset_${variant}_${section}_${tileIndex}`;
        // console.log('baseName:', baseName); // tileset_0_wall_8
        const scale = this.tileSize / DungeonConfig.TILE.TILE_SIZE;

        const base = this.scene.add
            .image(
                worldX * this.tileSize,
                worldY * this.tileSize,
                `${this.mapName}-atlas`,
                baseName,
            )
            .setOrigin(0)
            .setScale(scale)
            .setDepth(0);

        const animKey = `${variant}_${section}_${tileIndex}`; // 0_wall_8
        // console.log('animKey:', animKey);
        const anim = this.animationMap.get(animKey);
        if (
            this.animationsEnabled &&
            anim?.frames.length &&
            anim?.frames.length > 0
        ) {
            // Create animation
            if (!this.scene.anims.exists(animKey)) {
                this.scene.anims.create({
                    key: animKey,
                    frames: anim.frames.map(frame => ({
                        key: `${this.mapName}-atlas`,
                        frame,
                    })),
                    frameRate: 60 / anim.duration,
                    repeat: -1,
                });
            }

            const sprite = this.scene.add
                .sprite(
                    worldX * this.tileSize,
                    worldY * this.tileSize,
                    `${this.mapName}-atlas`,
                )
                .setOrigin(0)
                .setScale(scale)
                .setDepth(1);

            sprite.play(animKey);
            return { base, animation: sprite };
        }

        return { base };
    }

    private setupAnimations() {
        if (!this.animationsEnabled) return;

        this.animationMap.forEach((anim, key) => {
            if (!this.scene.anims.exists(key) && anim.frames.length > 0) {
                this.scene.anims.create({
                    key,
                    frames: anim.frames.map(frame => ({
                        key: `${this.mapName}-atlas`,
                        frame,
                    })),
                    frameRate: 60 / anim.duration,
                    repeat: -1,
                });
            }
        });
    }

    destroy() {
        this.container.destroy();
    }

    getSectionFromType(type: number): string {
        return this.SECTIONS[type] || 'wall';
    }
}
