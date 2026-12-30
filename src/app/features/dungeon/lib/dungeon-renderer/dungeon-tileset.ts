import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { Scene } from 'phaser';
import { removeAnimation } from '../../../../shared/lib/rendering/remove-animation';
import { STILL_SECONDARY_TILESETS } from '../../config/secondary-terrain.config';

interface AnimationData {
    frames: string[];
    duration: number;
    /** 'wall', 'secondary' or 'floor'. */
    section: string;
}

export class DungeonTileset {
    private readonly SECTIONS = ['wall', 'secondary', 'floor'] as const;
    private readonly animationMap = new Map<string, AnimationData>();
    private container: Phaser.GameObjects.Container;
    private animationsEnabled = true;
    private readonly ns = (k: string) => `ts:${this.mapName}:${k}`; // simple namespacer
    private readonly createdAnimKeys = new Set<string>();

    public readonly variantMap = new Map<string, string[]>();
    private readonly atlasKey: string; // <-- NEW
    // (container is optional; you can keep or remove it)
    constructor(
        private scene: Scene,
        public mapName: string,
        private tileSize: number,
        atlasKey?: string,
    ) {
        this.atlasKey = atlasKey ?? `${this.mapName}-atlas`; // <-- NEW
        this.container = scene.add.container();
        this.initializeTileData();
        this.setupAnimations();
    }

    private initializeTileData() {
        if (!this.scene.textures.exists(this.atlasKey)) return; // <-- CHANGED
        const frames = this.scene.textures.get(this.atlasKey).getFrameNames(); // <-- CHANGED

        frames.forEach((frameName: string) => {
            // Match base tiles (non-animation frames)
            const baseMatch = frameName.match(/tileset_([a-zA-Z0-9_]+)_(\w+)_(\d+)$/);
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
                const [_, variant, _sequence, duration, section, index] = animMatch;
                const animKey = `${variant}_${section}_${index}`;

                if (!this.animationMap.has(animKey)) {
                    this.animationMap.set(animKey, {
                        frames: [],
                        duration: parseInt(duration),
                        section,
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
        const scale = this.tileSize / DungeonConfig.TILE.TILE_SIZE;

        const base = this.scene.add
            .image(worldX * this.tileSize, worldY * this.tileSize, this.atlasKey, baseName) // <-- CHANGED
            .setOrigin(0)
            .setScale(scale)
            .setDepth(0);

        const animKeyCore = `${variant}_${section}_${tileIndex}`;
        const anim = this.animatesSection(section) ? this.animationMap.get(animKeyCore) : undefined;
        if (this.animationsEnabled && anim?.frames?.length) {
            const key = this.ns(animKeyCore);
            if (!this.scene.anims.exists(key)) {
                this.scene.anims.create({
                    key,
                    frames: anim.frames.map(frame => ({
                        key: this.atlasKey,
                        frame,
                    })), // <-- CHANGED
                    frameRate: 60 / anim.duration,
                    repeat: -1,
                });
                this.createdAnimKeys.add(key);
            }
            const sprite = this.scene.add
                .sprite(worldX * this.tileSize, worldY * this.tileSize, this.atlasKey) // <-- CHANGED
                .setOrigin(0)
                .setScale(scale)
                .setDepth(1);
            sprite.play(key);
            return { base, animation: sprite };
        }
        return { base };
    }

    /**
     * Whether this tileset's `section` plays its atlas animation. A tileset
     * whose secondary frames do not match its base tiles draws that layer
     * still (`STILL_SECONDARY_TILESETS`).
     */
    private animatesSection(section: string): boolean {
        return !(section === 'secondary' && STILL_SECONDARY_TILESETS.has(this.mapName));
    }

    private setupAnimations() {
        if (!this.animationsEnabled) return;
        this.animationMap.forEach((anim, core) => {
            if (!this.animatesSection(anim.section)) return;
            const key = this.ns(core);
            if (!this.scene.anims.exists(key) && anim.frames.length > 0) {
                this.scene.anims.create({
                    key,
                    frames: anim.frames.map(frame => ({
                        key: this.atlasKey,
                        frame,
                    })), // <-- CHANGED
                    frameRate: 60 / anim.duration,
                    repeat: -1,
                });
                this.createdAnimKeys.add(key);
            }
        });
    }

    destroy() {
        this.createdAnimKeys.forEach(k => this.scene.anims.exists(k) && removeAnimation(this.scene.anims, k));
        this.createdAnimKeys.clear();
        this.container.destroy();
    }

    getSectionFromType(type: number): string {
        return this.SECTIONS[type] || 'wall';
    }
}
