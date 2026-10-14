import type { GameObjects, Scene } from 'phaser';
import { BOSS_ARENAS } from '../../../config/boss-arenas.config';
import { DungeonConfig } from '../../../config/dungeon.config';
import { ZONE_REGISTRY, type ZoneRegistryEntry } from '../../../config/zone-registry';
import { TerrainType } from '../../dungeon-mystery';
import type { BossArena } from './boss-arena-builder';

/** Geometry comes from the existing room, never the painting or gameplay RNG. */
export function bossArenaRoom(arena: BossArena): { x: number; y: number; width: number; height: number } {
    const floor = arena.tiles.flatMap((column, x) => column.flatMap((tile, y) =>
        tile.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL ? [{ x, y }] : []));
    const left = Math.min(...floor.map(p => p.x));
    const top = Math.min(...floor.map(p => p.y));
    const size = DungeonConfig.TILE.TILE_SIZE;
    return {
        x: left * size,
        y: top * size,
        width: (Math.max(...floor.map(p => p.x)) - left + 1) * size,
        height: (Math.max(...floor.map(p => p.y)) - top + 1) * size,
    };
}

/** Owns only client-local art. Destroy also cancels a pending load. */
export class BossArenaBackdrop {
    private sprite?: GameObjects.Sprite;
    private cancelLoad?: () => void;
    private destroyed = false;
    private hidden: GameObjects.Image[] = [];

    constructor(private readonly scene: Scene) {}

    async show(
        dungeonId: string,
        arena: BossArena,
        tileRoots: readonly GameObjects.GameObject[],
        resolveUrl: (key: string) => string,
        reducedMotion: boolean,
    ): Promise<void> {
        const slug = BOSS_ARENAS[dungeonId];
        const zone = slug ? ZONE_REGISTRY.find(row => row.slug === slug) : undefined;
        if (!zone) return;
        const key = `boss-arena:${zone.frames?.sheet ?? zone.image}`;
        if (!await this.load(zone, key, resolveUrl) || this.destroyed) return;
        const room = bossArenaRoom(arena);
        const sprite = this.scene.add.sprite(0, 0, key, 0).setOrigin(0).setDepth(-1);
        const scale = Math.max(1, Math.ceil(Math.max(room.width / sprite.width, room.height / sprite.height)));
        // Cover the room at integer scale; crop scenery outside its bounds.
        const cropX = Math.floor((sprite.width - room.width / scale) / 2);
        const cropY = Math.floor((sprite.height - room.height / scale) / 2);
        sprite.setScale(scale).setPosition(room.x - cropX * scale, room.y - cropY * scale);
        sprite.setCrop(cropX, cropY, room.width / scale, room.height / scale);
        this.sprite = sprite;
        if (zone.frames && !reducedMotion) {
            // Sprite-local animation: no process/global animation registry ownership.
            sprite.anims.create({
                key,
                frames: Array.from({ length: zone.frames.count }, (_, frame) => ({ key, frame })),
                frameRate: zone.frames.fps,
                repeat: -1,
            });
            sprite.play(key);
        }
        // Only roots created by this floor's renderer are passed in. Its tiles
        // are children of containers, with both still and animated tile objects.
        for (const root of tileRoots) {
            const container = root as GameObjects.Container;
            for (const child of container.list ?? []) {
                const tile = child as GameObjects.Image;
                if (tile.x >= room.x && tile.x < room.x + room.width &&
                    tile.y >= room.y && tile.y < room.y + room.height && tile.visible) {
                    tile.setVisible(false);
                    this.hidden.push(tile);
                }
            }
        }
    }

    private load(zone: ZoneRegistryEntry, key: string, resolveUrl: (key: string) => string): Promise<boolean> {
        if (this.scene.textures.exists(key)) return Promise.resolve(true);
        return new Promise(resolve => {
            const event = `filecomplete-${zone.frames ? 'spritesheet' : 'image'}-${key}`;
            const finish = (loaded: boolean) => {
                this.scene.load.off(event, onComplete);
                this.scene.load.off('loaderror', onError);
                this.cancelLoad = undefined;
                resolve(loaded);
            };
            const onComplete = () => finish(true);
            const onError = (file: { key: string }) => { if (file.key === key) finish(false); };
            this.cancelLoad = () => finish(false);
            this.scene.load.once(event, onComplete);
            this.scene.load.on('loaderror', onError);
            if (zone.frames) {
                this.scene.load.spritesheet(key, resolveUrl(zone.frames.sheet), {
                    frameWidth: zone.frames.frameW, frameHeight: zone.frames.frameH,
                    endFrame: zone.frames.count - 1,
                });
            } else {
                this.scene.load.image(key, resolveUrl(zone.image));
            }
            if (!this.scene.load.isLoading()) this.scene.load.start();
        });
    }

    destroy(): void {
        this.destroyed = true;
        this.cancelLoad?.();
        this.sprite?.destroy();
        this.sprite = undefined;
        for (const tile of this.hidden) if (tile.scene) tile.setVisible(true);
        this.hidden = [];
    }
}
