import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { lightingAtTime, mixTint } from '../../../shared/lib/lighting/lighting-clock';
import { lightMapAmbient } from '../../../shared/lib/lighting/light-map';
import { isCanvasRenderer } from '../../../shared/lib/rendering/canvas-renderer';
import { acquireDuskTexture, acquireGlowTexture, acquireWindowTexture, lightingCache, lightingCanvas } from '../../../shared/lib/lighting/lighting-textures';
import { composeLightingTint, lightingCrossfadeMode, TownLighting } from '../../../shared/lib/lighting/town-lighting';
import type { LightingFrame, LightingProfile, LightingRegistration, LightingSurfaceDraw, LightingTarget, WindowSeed } from '../../../shared/lib/lighting/lighting.types';
import type { TownLightingService } from '../../services/scene-lighting/town-lighting.service';
import type { DistrictDescriptor, DistrictWorldArt } from './district-descriptor';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from './district-plumbing';

let rasterSerial = 0;

/** `Phaser.BlendModes.MULTIPLY` (this file imports Phaser's types only). */
const MULTIPLY_BLEND = 2;

/**
 * What the lighting reads the hour from: the town's shared clock, or one
 * pinned to a single hour for a set that is always lit the same way (the
 * beach cold open is always dusk, `BeachIntroScene`).
 */
export type LightingClock = Pick<TownLightingService, 'now' | 'profile' | 'subscribe'>;
const active = new WeakMap<object, DistrictLighting>();

/** Only explicit world art enters this bridge. Never pass signs with readable text,
 * names, prompts, chat/emotes or Angular overlays. No display-list traversal. */
export function registerDistrictArt(scene: object, target: LightingTarget): LightingRegistration | undefined {
    return active.get(scene)?.register(target);
}

/** Capture before an asset await, so old props cannot join a restarted scene. */
export function districtArtVisit(scene: object): () => boolean {
    const controller = active.get(scene);
    return () => active.get(scene) === controller;
}

/** A fresh visit invalidates even continuations which resume after the scene restarts. */
export class DistrictLightingVisit {
    private generation = 0;
    begin(): () => boolean {
        this.generation++;
        return this.current();
    }
    current(): () => boolean {
        const generation = this.generation;
        return () => generation === this.generation;
    }
    cancel(): void { this.generation++; }
}

interface TilePair {
    source: Phaser.Tilemaps.TilemapLayer;
    prepared?: boolean;
    dusk?: Phaser.Tilemaps.TilemapLayer;
    tiles: { source: Phaser.Tilemaps.Tile; dusk?: Phaser.Tilemaps.Tile; tint: number }[];
}

interface TileWindows {
    layers: readonly Phaser.Tilemaps.TilemapLayer[];
    seeds: readonly WindowSeed[];
    depth: number;
    prepared?: boolean;
}

/** Clone into an independent map: source tile data/colliders are never reparented. */
export function cloneLightingTileLayer(
    scene: Phaser.Scene, source: Phaser.Tilemaps.TilemapLayer, textures: readonly string[],
): Phaser.Tilemaps.TilemapLayer {
    const map = scene.make.tilemap({ tileWidth: source.layer.tileWidth, tileHeight: source.layer.tileHeight,
        width: source.layer.width, height: source.layer.height });
    try {
        const sets = source.tileset.map((set, index) => {
            const copy = map.addTilesetImage(set.name, textures[index], set.tileWidth, set.tileHeight,
                set.tileMargin, set.tileSpacing, set.firstgid);
            if (!copy) throw new Error('Lighting tileset unavailable');
            copy.tileData = set.tileData;
            copy.tileProperties = set.tileProperties;
            copy.tileOffset.copy(set.tileOffset);
            return copy;
        });
        const layer = map.createBlankLayer('lighting', sets);
        if (!layer) throw new Error('Lighting tile layer unavailable');
        for (const row of source.layer.data) for (const tile of row) {
            if (!tile || tile.index < 0) continue;
            const copy = layer.putTileAt(tile.index, tile.x, tile.y, false);
            copy?.copy(tile);
            if (copy) copy.tintMode = tile.tintMode;
        }
        layer.setRenderOrder(source.tilemap.renderOrder);
        // The dusk copy draws over its source, so it seams wherever the source would.
        layer.vertexRoundMode = source.vertexRoundMode;
        layer.once('destroy', () => map.destroy());
        return layer;
    } catch (error) { map.destroy(); throw error; }
}

/** Draw a STATIC orthogonal tile composition into world pixels. Seeds are world
 * coordinates, never coordinates on the tileset page (which repeats across town).
 * Cropping to the openings bounds keeps the retained raster in the shared budget. */
export function rasterTileWindows(
    layers: readonly Phaser.Tilemaps.TilemapLayer[], canvas: HTMLCanvasElement, left: number, top: number,
): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Lighting canvas unavailable');
    ctx.imageSmoothingEnabled = false;
    for (const layer of [...layers].sort((a, b) => a.depth - b.depth)) {
        if (!layer.visible) continue;
        const matrix = layer.getWorldTransformMatrix();
        for (const row of layer.layer.data) for (const tile of row) {
            if (!tile || tile.index < 0 || !tile.visible) continue;
            const set = layer.gidMap[tile.index];
            const uv = set?.getTileTextureCoordinates(tile.index) as { x: number; y: number } | null;
            if (!set?.image || !uv) continue;
            ctx.save();
            ctx.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.tx - left, matrix.ty - top);
            ctx.globalAlpha = layer.alpha * tile.alpha;
            const x = tile.pixelX + set.tileOffset.x;
            const y = tile.pixelY + tile.height - set.tileHeight + set.tileOffset.y;
            ctx.translate(x + set.tileWidth / 2, y + set.tileHeight / 2);
            ctx.rotate(tile.rotation);
            ctx.scale(tile.flipX ? -1 : 1, tile.flipY ? -1 : 1);
            ctx.drawImage(set.image.getSourceImage() as CanvasImageSource, uv.x, uv.y, set.tileWidth, set.tileHeight,
                -set.tileWidth / 2, -set.tileHeight / 2, set.tileWidth, set.tileHeight);
            ctx.restore();
        }
    }
}

/**
 * The Canvas renderer's night (`shared/lib/rendering/canvas-renderer.ts`):
 * Canvas draws no tint, so the per-sprite day/night grade `TownLighting`
 * gives a map shows nothing there. On Canvas a map that has no light map of
 * its own lights as one instead: the profile goes `lightMap` (no tint, no
 * dusk bake, no window glow) and one MULTIPLY rectangle of the light map's
 * ambient (`lightMapAmbient`) lies over the world at the light map's depth,
 * under the world's UI, as the square's flat fallback draws it. It reaches
 * well past the map, so a letterbox's mirrored margin darkens with it.
 */
export const CANVAS_NIGHT_REACH_PX = 16_384;

/** Adapts tile/painted maps to the service-free renderer; owns all per-visit work. */
export class DistrictLighting {
    private readonly renderer: TownLighting;
    private readonly profile: LightingProfile;
    /** The Canvas renderer's night: one MULTIPLY ambient rectangle (null on WebGL, and where the map has its own light map). */
    private readonly canvasNight: Phaser.GameObjects.Rectangle | null = null;
    private readonly releases: (() => void)[] = [];
    private readonly pending: Promise<unknown>[] = [];
    private readonly pairs: TilePair[] = [];
    private readonly windows: TileWindows[] = [];
    private readonly emissions: Phaser.GameObjects.Image[] = [];
    private dead = false;
    private suspended = false;
    private readonly tick = (): void => {
        if (this.dead || this.suspended) return;
        this.prepareDeferredArt();
        const frame = lightingAtTime(this.clock.now(), this.profile);
        this.renderer.update(frame);
        if (this.canvasNight) {
            const ambient = this.profile.alwaysDaytime ? 0xffffff : lightMapAmbient(frame);
            this.canvasNight.setVisible(ambient !== 0xffffff).setFillStyle(ambient, 1);
            return;
        }
        this.renderTiles(frame);
    };
    private readonly sleep = (): void => this.suspend();
    private readonly wake = (): void => this.resume();
    private readonly shutdown = (): void => this.destroy();

    static create(scene: Phaser.Scene, descriptor: Pick<DistrictDescriptor, 'lighting'>, clock: LightingClock): DistrictLighting | undefined {
        return descriptor.lighting ? new DistrictLighting(scene, descriptor.lighting, clock) : undefined;
    }

    private constructor(private readonly scene: Phaser.Scene, profile: LightingProfile, private readonly clock: LightingClock) {
        // Before the clock's profile, whose live getters (always daytime,
        // reduced motion) a spread afterward would freeze.
        const canvasNight = isCanvasRenderer(scene) && !profile.lightMap;
        this.profile = clock.profile(canvasNight ? { ...profile, lightMap: true } : profile);
        if (canvasNight) {
            const reach = CANVAS_NIGHT_REACH_PX;
            this.canvasNight = scene.add.rectangle(-reach, -reach, reach * 3, reach * 3, 0xffffff, 1)
                .setOrigin(0, 0).setDepth(DISTRICT_LIGHTING_DEPTHS.lightMap).setName('light-map:canvas')
                .setBlendMode(MULTIPLY_BLEND).setVisible(false);
        }
        this.renderer = new TownLighting(scene, this.profile, clock.now);
        active.set(scene, this);
        this.releases.push(clock.subscribe(this.tick));
        scene.events.on('postupdate', this.tick);
        scene.events.on('sleep', this.sleep); scene.events.on('pause', this.sleep);
        scene.events.on('wake', this.wake); scene.events.on('resume', this.wake);
        scene.events.once('shutdown', this.shutdown); scene.events.once('destroy', this.shutdown);
        scene.game.events.on('focus', this.tick); scene.game.events.on('visible', this.tick);
        if (profile.pools?.length) this.track(acquireGlowTexture(scene.textures));
    }

    register(target: LightingTarget): LightingRegistration {
        if (!this.dead) {
            if (target.kind === 'surface' && !this.profile.alwaysDaytime && !this.profile.lightMap) {
                this.track(acquireDuskTexture(this.scene.textures, target.sprite.texture));
                if (target.windows?.length) this.track(acquireWindowTexture(this.scene.textures, target.sprite.texture, target.windows));
            }
            if (target.emissive) this.track(acquireGlowTexture(this.scene.textures));
        }
        return this.renderer.register(target);
    }

    /** The map's art, and the profile's `windows` on it: openings belong to the
     * below painting where there is one, otherwise to the tile layers under the
     * player (an above-player layer would paint roofs into the raster). */
    mount(art: DistrictWorldArt): void {
        const windows = this.profile.windows ?? [];
        if (art.below) this.register({ sprite: art.below, kind: 'surface',
            ...(windows.length ? { windows, emissionDepth: DISTRICT_LIGHTING_DEPTHS.windows } : {}) });
        if (art.above) this.register({ sprite: art.above, kind: 'surface' });
        if (this.dead) return;
        for (const source of art.tileLayers) this.pairs.push({ source,
            tiles: source.layer.data.flat().filter(tile => tile && tile.index >= 0)
                .map(tile => ({ source: tile, tint: tile.tint })) });
        if (!art.below) this.tileWindows(art.tileLayers.filter(layer => layer.depth < DISTRICT_DEPTHS.above), windows);
        this.tick();
    }

    /** The lit surfaces as drawn now (`TownLighting.surfaceDraws`), for `__pmdTestApi.timeOfDayLayer`. */
    surfaceDraws(): LightingSurfaceDraw[] { return this.dead ? [] : this.renderer.surfaceDraws(); }

    /** A world-art anchor can opt into a bloom without registering its label. */
    lightAnchor(sprite: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite): LightingRegistration {
        return this.register({ sprite, kind: 'actor', emissive: true, lightDepth: DISTRICT_LIGHTING_DEPTHS.groundLight });
    }

    private track<T>(lease: { ready: Promise<T>; release(): void }): Promise<T> {
        this.releases.push(() => lease.release());
        this.pending.push(lease.ready);
        return lease.ready;
    }

    /** Remember authored work during daytime; start it once when lighting is enabled.
     * Pending and ready leases survive toggles, and are released with this visit. */
    private prepareDeferredArt(): void {
        if (this.profile.alwaysDaytime) return;
        for (const pair of this.pairs) {
            if (pair.prepared) continue;
            pair.prepared = true;
            this.pending.push(this.prepareTiles(pair));
        }
        for (const windows of this.windows) {
            if (windows.prepared) continue;
            windows.prepared = true;
            this.pending.push(this.prepareWindows(windows.layers, windows.seeds, windows.depth)
                .catch(() => { /* Optional emission allocation failed. */ }));
        }
    }

    private async prepareTiles(pair: TilePair): Promise<void> {
        const source = pair.source;
        const mode = lightingCrossfadeMode(this.scene);
        if (mode === null) return;
        const resources = await Promise.all(source.tileset.map(set => set.image
            ? this.track(acquireDuskTexture(this.scene.textures, set.image)) : Promise.resolve(null)));
        if (this.dead || resources.some(resource => !resource)) return;
        try {
            const dusk = cloneLightingTileLayer(this.scene, source, resources.map(resource => resource!.texture.key));
            pair.dusk = dusk.setBlendMode(mode).setAlpha(0);
            for (const tile of pair.tiles) tile.dusk = dusk.getTileAt(tile.source.x, tile.source.y) ?? undefined;
            this.tick();
        } catch { /* Allocation failure keeps the original layer, composed-tint only. */ }
    }

    /** Explicit owning layers: readable sign layers must never be included. */
    tileWindows(layers: readonly Phaser.Tilemaps.TilemapLayer[], seeds: readonly WindowSeed[], depth = DISTRICT_LIGHTING_DEPTHS.windows): void {
        if (!seeds.length || this.dead) return;
        this.windows.push({ layers, seeds, depth });
        this.tick();
    }

    private async prepareWindows(layers: readonly Phaser.Tilemaps.TilemapLayer[], seeds: readonly WindowSeed[], depth: number): Promise<void> {
        const left = Math.floor(Math.min(...seeds.map(seed => seed.opening.x)));
        const top = Math.floor(Math.min(...seeds.map(seed => seed.opening.y)));
        const width = Math.ceil(Math.max(...seeds.map(seed => seed.opening.x + seed.opening.width))) - left;
        const height = Math.ceil(Math.max(...seeds.map(seed => seed.opening.y + seed.opening.height))) - top;
        const raster = await this.track(lightingCache(this.scene.textures).acquire({},
            width * height * BALANCE.lighting.retainedBytesPerPixel, () => {
                const canvas = lightingCanvas(width, height);
                let texture: Phaser.Textures.CanvasTexture | null = null;
                try {
                    rasterTileWindows(layers, canvas, left, top);
                    texture = this.scene.textures.addCanvas(`__district-window-raster-${rasterSerial++}`, canvas);
                    if (!texture) throw new Error('Lighting raster unavailable');
                    const key = texture.key;
                    return { texture, bytes: width * height * BALANCE.lighting.retainedBytesPerPixel,
                        destroy: () => { this.scene.textures.remove(key); canvas.width = 0; canvas.height = 0; } };
                } catch (error) { texture?.destroy(); canvas.width = 0; canvas.height = 0; throw error; }
            }));
        if (!raster || this.dead) return;
        const local = seeds.map(seed => ({ ...seed, x: seed.x - left, y: seed.y - top,
            opening: { ...seed.opening, x: seed.opening.x - left, y: seed.opening.y - top } }));
        const mask = await this.track(acquireWindowTexture(this.scene.textures, raster.texture, local));
        if (!mask || this.dead) return;
        const image = this.scene.add.image(left + mask.x, top + mask.y, mask.texture.key, '__BASE').setOrigin(0).setDepth(depth).setAlpha(0);
        this.emissions.push(image);
        this.tick();
    }

    /** Includes work registered by subclass staging hooks and nested preparations. */
    async ready(): Promise<void> {
        let count = 0;
        while (!this.dead && count < this.pending.length) {
            const batch = this.pending.slice(count);
            count = this.pending.length;
            await Promise.all(batch);
        }
        if (!this.dead) this.tick();
    }

    private renderTiles(frame: LightingFrame): void {
        if (this.dead || this.suspended) return;
        const fallback = composeLightingTint(frame.tint, mixTint(0xffffff, BALANCE.lighting.grade.actorTint, frame.duskMix));
        for (const { source, dusk, tiles } of this.pairs) {
            if (dusk) {
                dusk.setPosition(source.x, source.y).setScale(source.scaleX, source.scaleY).setRotation(source.rotation)
                    .setScrollFactor(source.scrollFactorX, source.scrollFactorY).setDepth(source.depth)
                    .setVisible(source.visible).setAlpha(source.alpha * frame.duskMix);
                dusk.timeElapsed = source.timeElapsed;
                this.scene.children.moveAbove(dusk, source);
            }
            for (const tile of tiles) {
                tile.source.tint = composeLightingTint(tile.tint, dusk ? mixTint(0, frame.tint, 1 - frame.duskMix) : fallback);
                if (tile.dusk) tile.dusk.tint = composeLightingTint(tile.tint, frame.tint);
            }
        }
        for (const image of this.emissions) image.setAlpha(frame.emissiveStrength * frame.lightModulation);
    }

    suspend(): void {
        if (this.dead) return;
        this.suspended = true;
        this.renderer.suspend();
        this.canvasNight?.setVisible(false);
        for (const pair of this.pairs) {
            for (const tile of pair.tiles) tile.source.tint = tile.tint;
            pair.dusk?.setVisible(false);
        }
        for (const image of this.emissions) image.setAlpha(0);
    }
    resume(): void { if (!this.dead) { this.suspended = false; this.renderer.resume(); this.tick(); } }
    destroy(): void {
        if (this.dead) return;
        this.suspend();
        this.dead = true;
        this.renderer.destroy();
        this.canvasNight?.destroy();
        for (const pair of this.pairs) pair.dusk?.destroy();
        for (const image of this.emissions) image.destroy();
        for (const release of this.releases) release();
        this.scene.events.off('postupdate', this.tick);
        this.scene.events.off('sleep', this.sleep); this.scene.events.off('pause', this.sleep);
        this.scene.events.off('wake', this.wake); this.scene.events.off('resume', this.wake);
        this.scene.events.off('shutdown', this.shutdown); this.scene.events.off('destroy', this.shutdown);
        this.scene.game.events.off('focus', this.tick); this.scene.game.events.off('visible', this.tick);
        if (active.get(this.scene) === this) active.delete(this.scene);
    }
}
