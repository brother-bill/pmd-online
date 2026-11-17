import { DistrictAmbience, readAmbiencePixels } from '../../../../core/scenes/district-kit/ambience/district-ambience';
import { BOSS_ARENA_AMBIENCE } from '../../config/boss-arena-ambience.config';
import { nativeCoverZoneAmbiencePresentation } from '../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import type { GameObjects, Scene } from 'phaser';
import { mountPagedZoneAnimation } from '../../../../shared/lib/zone-ambience/zone-paged-animation';
import { liveZoneAnimation } from '../../../../shared/lib/zone-ambience/live-zone-animation';
import type { LiveZoneAnimation } from '../../../../shared/lib/zone-ambience/live-zone-animation';
import { onReducedMotionChange } from '../../../../shared/lib/motion/reduced-motion';
import { BOSS_ARENAS } from '../../../../shared/config/maps/boss-arenas.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { ZONE_REGISTRY, type ZoneRegistryEntry } from '../../../../shared/config/zones/zone-registry';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { BossArena } from './boss-arena-builder';

export interface BossArenaBackdropObjectObservation {
    readonly name: string;
    readonly x: number;
    readonly y: number;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly depth: number;
    readonly visible: boolean;
    readonly crop: Readonly<{ x: number; y: number; width: number; height: number }> | null;
}

export interface BossArenaBackdropTrackedObjectObservation extends BossArenaBackdropObjectObservation {
    readonly objectId: number;
}

export interface BossArenaBackdropObservation {
    readonly ownerId: number;
    readonly generation: number;
    readonly state: 'absent' | 'loading' | 'ready' | 'suspended' | 'destroyed' | 'failed';
    readonly slug: string | null;
    readonly presentation: Readonly<{ scale: number; origin: Readonly<{ x: number; y: number }>; crop: Readonly<{ x: number; y: number; width: number; height: number }> | null; depth: number }> | null;
    readonly objects: readonly BossArenaBackdropTrackedObjectObservation[];
    readonly actors: readonly BossArenaBackdropObjectObservation[];
    readonly ambience: ReturnType<DistrictAmbience['diagnostics']> | null;
}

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

export interface BossArenaBackdropDependencies {
    sheets: Pick<SheetLoaderService, 'initFromCache' | 'get' | 'ensureLoaded' | 'frameNames'>;
}

/** Owns only client-local art. Destroy also cancels a pending load. */
export class BossArenaBackdrop {
    // Diagnostic identity only: never consumes gameplay RNG or mutates rendered objects.
    private static nextOwnerId = 0;
    private readonly ownerId = ++BossArenaBackdrop.nextOwnerId;
    private readonly objectIds = new WeakMap<GameObjects.GameObject, number>();
    private nextObjectId = 0;
    private generation = 0;
    private ambience?: DistrictAmbience;
    private readonly shutdown = () => this.destroy();
    private sprite?: GameObjects.Sprite;
    private paged?: LiveZoneAnimation;
    private stopMotion?: () => void;
    private cancelLoad?: () => void;
    private destroyed = false;
    private baseFailed = false;
    private hidden: GameObjects.Image[] = [];
    private slug: string | null = null;
    private presentation?: ReturnType<typeof nativeCoverZoneAmbiencePresentation>;

    constructor(private readonly scene: Scene, private readonly dependencies: BossArenaBackdropDependencies) {
        scene.events.once('shutdown', this.shutdown);
        scene.events.once('destroy', this.shutdown);
    }

    ambienceDiagnostics() { return this.ambience?.diagnostics(); }

    /** Read-only copies of the live backdrop and ambience objects for acceptance diagnostics. */
    observation(): BossArenaBackdropObservation {
        const diagnostics = this.ambience?.diagnostics() ?? null;
        const state = this.destroyed ? 'destroyed' : diagnostics?.state ?? (this.baseFailed ? 'failed' : this.sprite ? 'loading' : 'absent');
        const objects: BossArenaBackdropTrackedObjectObservation[] = [];
        const readObject = (object: GameObjects.GameObject) => {
            let objectId = this.objectIds.get(object);
            if (objectId === undefined) {
                objectId = ++this.nextObjectId;
                this.objectIds.set(object, objectId);
            }
            const live = object as GameObjects.GameObject & {
                x: number; y: number; scaleX: number; scaleY: number; depth: number; visible: boolean;
                name?: string; _crop?: { x?: number; y?: number; width?: number; height?: number };
            };
            const crop = live._crop && [live._crop.x, live._crop.y, live._crop.width, live._crop.height]
                .every(value => typeof value === 'number')
                ? { x: live._crop.x!, y: live._crop.y!, width: live._crop.width!, height: live._crop.height! } : null;
            objects.push({ objectId, name: live.name ?? '', x: live.x, y: live.y, scaleX: live.scaleX, scaleY: live.scaleY,
                depth: live.depth, visible: live.visible, crop });
        };
        if (this.sprite) readObject(this.sprite);
        for (const child of this.scene.children?.list ?? []) {
            if (child !== this.sprite && this.slug && child.name.startsWith(`${this.slug}:biome:`)) readObject(child);
        }
        const presentation = this.presentation;
        return {
            ownerId: this.ownerId, generation: this.generation, state, slug: this.slug,
            presentation: presentation ? {
                scale: presentation.scale, origin: { ...presentation.origin },
                crop: presentation.crop ? { ...presentation.crop } : null, depth: presentation.depth ?? -1,
            } : null,
            objects: objects.map(object => ({ ...object, crop: object.crop ? { ...object.crop } : null })),
            actors: [],
            ambience: diagnostics ? { ...diagnostics, issues: [...diagnostics.issues] } : null,
        };
    }

    async show(
        dungeonId: string,
        arena: BossArena,
        tileRoots: readonly GameObjects.GameObject[],
        resolveUrl: (key: string) => string,
        reducedMotion: boolean | (() => boolean),
    ): Promise<void> {
        this.retire();
        if (this.destroyed) return;
        const generation = this.generation;
        const current = () => !this.destroyed && this.generation === generation;
        const slug = BOSS_ARENAS[dungeonId];
        const zone = slug ? ZONE_REGISTRY.find(row => row.slug === slug) : undefined;
        if (!zone) return;
        this.slug = zone.slug;
        const room = bossArenaRoom(arena);
        const metadata = BOSS_ARENA_AMBIENCE[zone.slug];
        if (!metadata) return;
        const originalPaintingUrl = resolveUrl(zone.image);
        const presentation = nativeCoverZoneAmbiencePresentation(metadata.painting, room, -0.5);
        const crop = presentation.crop!;
        const applyCrop = (target: GameObjects.Sprite) => {
            target.setScale(presentation.scale).setPosition(
                room.x - crop.x * presentation.scale, room.y - crop.y * presentation.scale);
            target.setCrop(crop.x, crop.y, crop.width, crop.height);
        };
        const paged = zone.frames && 'pages' in zone.frames;
        const key = `boss-arena:${zone.frames && 'sheet' in zone.frames ? zone.frames.sheet : zone.image}`;
        const readMotion = typeof reducedMotion === 'function' ? reducedMotion : () => reducedMotion;
        if (!await this.load(paged ? { ...zone, frames: undefined } : zone, key, resolveUrl)) {
            if (current()) this.baseFailed = true;
            return;
        }
        if (!current()) return;
        const sprite = this.scene.add.sprite(0, 0, key, 0).setOrigin(0).setDepth(-1);
        applyCrop(sprite);
        this.sprite = sprite;
        this.presentation = presentation;
        // Decoration has its own lifetime and failure boundary. Combat waits only
        // for the existing base-art path, never sidecars, pixels or biome sheets.
        this.dependencies.sheets.initFromCache(this.scene, ['bg']);
        this.ambience = new DistrictAmbience(this.scene, {
            slug: zone.slug, sidecarUrl: metadata.sidecarUrl, biome: zone, presentation,
        }, {
            isVisitValid: current, reducedMotion: readMotion,
            lightingFrame: () => lightingAtMinute(0, { alwaysDaytime: true }),
        }, {
            paintingKey: key, painting: metadata.painting,
            pixels: signal => readAmbiencePixels(originalPaintingUrl, current, signal),
            sheets: this.dependencies.sheets, alwaysDaytime: () => true,
        });
        if (zone.frames && 'pages' in zone.frames) {
            const frames = zone.frames;
            this.paged = liveZoneAnimation(this.scene, {
                reducedMotion: readMotion, isCurrent: current,
                load: (signal, current) => mountPagedZoneAnimation(this.scene, frames, resolveUrl, {
                    reducedMotion: false, depth: -1, signal, isCurrent: current, onFrame: applyCrop,
                }),
                onLayer: layer => { if (layer) applyCrop(layer.sprite); sprite.setVisible(!layer); },
            });
            await this.paged.ready;
            if (!current()) return;
        } else if (zone.frames && 'sheet' in zone.frames) {
            sprite.anims.create({
                key, frames: Array.from({ length: zone.frames.count }, (_, frame) => ({ key, frame })),
                frameRate: zone.frames.fps, repeat: -1,
            });
            const syncMotion = () => {
                if (!current()) return;
                if (readMotion()) sprite.stop().setFrame(0);
                else sprite.play(key);
            };
            this.stopMotion = onReducedMotionChange(syncMotion);
            syncMotion();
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
            if (zone.frames && 'sheet' in zone.frames) {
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
        if (this.destroyed) return;
        this.destroyed = true;
        this.retire();
        this.scene.events.off('shutdown', this.shutdown);
        this.scene.events.off('destroy', this.shutdown);
    }

    private retire(): void {
        ++this.generation;
        this.ambience?.destroy();
        this.ambience = undefined;
        this.cancelLoad?.();
        this.stopMotion?.();
        this.stopMotion = undefined;
        this.paged?.destroy();
        this.sprite?.destroy();
        this.paged = undefined;
        this.sprite = undefined;
        this.presentation = undefined;
        this.slug = null;
        this.baseFailed = false;
        for (const tile of this.hidden) if (tile.scene) tile.setVisible(true);
        this.hidden = [];
    }
}
