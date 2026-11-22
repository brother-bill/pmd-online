import type Phaser from 'phaser';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type {
    ZoneAmbienceDependencies, ZoneAmbienceDiagnostics, ZoneAmbienceQuality, ZoneAmbienceRenderer, ZoneAmbienceSpec, ZoneWaterRegion,
} from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec, zoneAmbienceQuality } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { packWaterStrip, WATER_STRIP_GUTTER_PX } from '../../district-painted-water';
import type { PixelBuffer } from '../../district-water-mask';
import type { ZoneAmbiencePresentation } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { clipZoneAmbienceSprite, projectZoneAmbiencePoint } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../district-plumbing';
import { bakeWaterFrame, waterFrameIndex, wrapWater } from './water-frame';
import { glintArmLength, glintShape, glintsForQuality, placeRegionGlints, thinWaterGlints, waterGlintLevel } from './water-glints';
import type { WaterGlintSpot } from './water-glints';
import { iterateWaterRegions } from './water-regions';
import type { RasterWaterRegion } from './water-regions';

const limits = BALANCE.zoneAmbience.limits;
const glintTuning = BALANCE.zoneAmbience.water.glint;
/** Phaser's built-in solid white texture, 4x4 (`images.white`, which the game config leaves at its default). */
export const WATER_GLINT_TEXTURE = '__WHITE';
const WHITE_TEXTURE_PX = 4;
/**
 * What a reservation is for. `authored` is a sidecar's own atlas (a water
 * region, the lava strip); `decoration` is everything drawn over them (biome
 * motes, caustics and sheets, the lava glow, spray and glint particles).
 */
export type ZoneAmbienceUse = 'authored' | 'decoration';
/**
 * One visit's resources. Supply the SAME instance to every adapter in one
 * visit.
 *
 * Authored atlases come first whatever order the adapters mount in: they have
 * their own texture pool (`maxTextures`), and the bytes the visit owner says
 * they will hold (`authoredBytes`, from `waterAtlasClaim` and `lavaAtlasClaim`)
 * are set aside, so decoration only ever gets what is left of the shared
 * byte budget. A biome mote reserved before the water's painting read finished
 * once took Rub-a-Dub River's east waterfall's texture (2026-11-22).
 */
export class ZoneAmbienceBudget {
    private readonly bytes: Record<ZoneAmbienceUse, number> = { authored: 0, decoration: 0 };
    private readonly textures: Record<ZoneAmbienceUse, number> = { authored: 0, decoration: 0 };
    private particles = 0;
    private readonly authoredBytes: number;
    constructor(authoredBytes = 0) {
        this.authoredBytes = Number.isFinite(authoredBytes) && authoredBytes > 0 ? authoredBytes : 0;
    }
    reserve(bytes: number, textures = 0, particles = 0, use: ZoneAmbienceUse = 'decoration'): (() => void) | null {
        if (!Number.isFinite(bytes) || bytes < 0 || !Number.isInteger(textures) || textures < 0 ||
            !Number.isInteger(particles) || particles < 0) return null;
        // Decoration may not spend the authored atlases' unspent claim.
        const authored = use === 'authored' ? this.bytes.authored : Math.max(this.bytes.authored, this.authoredBytes);
        const textureCap = use === 'authored' ? limits.maxTextures : limits.maxDecorationTextures;
        if (authored + this.bytes.decoration + bytes > limits.resourceBudgetBytes ||
            this.textures[use] + textures > textureCap || this.particles + particles > limits.maxParticles) return null;
        this.bytes[use] += bytes; this.textures[use] += textures; this.particles += particles;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            this.bytes[use] -= bytes; this.textures[use] -= textures; this.particles -= particles;
        };
    }
}

/**
 * Columns (or rows) whose pixel centers can fall inside `[min, max]`: the
 * raster's own rule, so a region's mask bounds never exceed this.
 */
function centerSpan(min: number, max: number, size: number): number {
    const first = Math.max(0, Math.ceil(min - 0.5)), last = Math.min(size - 1, Math.floor(max - 0.5));
    return Math.max(0, last - first + 1);
}
/** An outline's box as the raster can fill it, never smaller than its mask bounds. */
export function outlineAtlasBounds(outline: readonly { x: number; y: number }[], painting: { width: number; height: number }): { w: number; h: number } {
    const xs = outline.map(point => point.x), ys = outline.map(point => point.y);
    return { w: centerSpan(Math.min(...xs), Math.max(...xs), painting.width), h: centerSpan(Math.min(...ys), Math.max(...ys), painting.height) };
}
/** One water region's atlas: its frames side by side over the mask bounds, plus the spray row a spraying fall carries. */
export function waterAtlasSize(bounds: { w: number; h: number }, region: ZoneWaterRegion): { width: number; height: number; bytes: number } {
    const width = BALANCE.zoneAmbience.water.frameCount * (bounds.w + WATER_STRIP_GUTTER_PX) - WATER_STRIP_GUTTER_PX;
    const height = bounds.h + (region.kind === 'falling' && region.spray ? BALANCE.zoneAmbience.water.spray.sizePx : 0);
    return { width, height, bytes: width * height * limits.retainedBytesPerPixel };
}
function atlasFits(width: number, height: number): boolean {
    return width <= limits.maxAtlasDimension && height <= limits.maxAtlasDimension && width * height <= limits.maxAtlasPixels;
}
/**
 * The bytes a sidecar's water atlases will hold, read from the outlines alone
 * (no raster, no pixels): an upper bound, since a mask never leaves its
 * outline's box. A region the atlas limits refuse claims nothing; it never mounts.
 */
export function waterAtlasClaim(spec: Pick<ZoneAmbienceSpec, 'water' | 'painting'>): number {
    let bytes = 0;
    for (const region of spec.water) {
        const size = waterAtlasSize(outlineAtlasBounds(region.outline, spec.painting), region);
        if (size.bytes > 0 && atlasFits(size.width, size.height)) bytes += size.bytes;
    }
    return bytes;
}

export interface WaterRendererOptions {
    paintingKey: string;
    /** Already-loaded painting/CORS pixels; async readers are optional and service-free. */
    pixels: PixelBuffer | (() => Promise<PixelBuffer | null>);
    budget: ZoneAmbienceBudget;
    depth?: number;
    presentation?: ZoneAmbiencePresentation;
    /** Explicit authoring override. Default shore foam includes island/hole boundaries. */
    excludeHoleFoam?: readonly string[];
    /** The moonlight glints' depth; the presentation's, else `DISTRICT_LIGHTING_DEPTHS.emissive` (over the night's light map). */
    glintDepth?: number;
}
interface CachedAtlas { key: string; bytes: number; refs: number }
interface WaterLayer { sprite: Phaser.GameObjects.Sprite; region: ZoneWaterRegion; bytes: number; x: number; y: number; width: number; height: number }
interface Spray { sprite: Phaser.GameObjects.Sprite; x: number; y: number; phase: number }
/** A glint's plus: one bar across, one down, both from `WATER_GLINT_TEXTURE`. */
interface Glint { spot: WaterGlintSpot; across: Phaser.GameObjects.Sprite; down: Phaser.GameObjects.Sprite; release: () => void }
const caches = new WeakMap<object, WeakMap<object, Map<string, CachedAtlas>>>();
let serial = 0;
function paintingCache(registry: object, painting: object): Map<string, CachedAtlas> {
    let paintings = caches.get(registry);
    if (!paintings) { paintings = new WeakMap(); caches.set(registry, paintings); }
    let cache = paintings.get(painting);
    if (!cache) { cache = new Map(); paintings.set(painting, cache); }
    return cache;
}

/**
 * No tweens, gameplay RNG, injected services, per-frame uploads or bitmap masks.
 *
 * At night still and flowing water also catches moonlight: sparse glints
 * (`water-glints.ts`) placed inside each region's mask when the painting is
 * read, their sprites made at the hour's first emissive strength and drawn
 * over the light map with that strength. By day nothing of theirs exists, so
 * the day look, the atlases and the budget are what they were.
 */
export class WaterRenderer implements ZoneAmbienceRenderer {
    readonly ready: Promise<boolean>;
    private dead = false;
    private suspended = false;
    private elapsedMs = 0;
    private loaded = false;
    private failed = false;
    private readonly issues: string[] = [];
    private readonly layers: WaterLayer[] = [];
    private readonly spray: Spray[] = [];
    /** Full quality's glint spots, read once from the mask; Light draws a subset of them. */
    private glintSpots: WaterGlintSpot[] = [];
    private readonly glints: Glint[] = [];
    /** The quality the glint sprites were made for; null until the first dusk (or after the region they sat on went). */
    private glintQuality: ZoneAmbienceQuality | null = null;
    private readonly releases = new Set<() => void>();
    private readonly sleep = (): void => this.suspend();
    private readonly wake = (): void => this.resume();
    private readonly shutdown = (): void => this.destroy();
    private readonly tick = (_time: number, delta: number): void => this.update(delta);

    constructor(private readonly scene: Phaser.Scene, private readonly spec: ZoneAmbienceSpec,
        private readonly dependencies: ZoneAmbienceDependencies, private readonly options: WaterRendererOptions) {
        this.spec = parseZoneAmbienceSpec(spec, spec.slug) ?? spec;
        scene.events.on('update', this.tick);
        scene.events.on('sleep', this.sleep); scene.events.on('pause', this.sleep);
        scene.events.on('wake', this.wake); scene.events.on('resume', this.wake);
        scene.events.once('shutdown', this.shutdown); scene.events.once('destroy', this.shutdown);
        this.ready = this.prepare().catch(() => {
            this.failed = true; this.issues.push('Water allocation or pixel read failed');
            this.clearOwned();
            return false;
        });
    }

    private valid(): boolean {
        if (this.dead) return false;
        if (!this.dependencies.isVisitValid()) { this.destroy(); return false; }
        return true;
    }
    private async prepare(): Promise<boolean> {
        if (!this.valid()) return false;
        if (!this.scene.textures.exists(this.options.paintingKey)) {
            this.failed = true; this.issues.push('Painting unavailable'); return false;
        }
        const painting = this.scene.textures.get(this.options.paintingKey);
        const pixels = typeof this.options.pixels === 'function' ? await this.options.pixels() : this.options.pixels;
        if (!this.valid()) return false;
        if (!pixels || pixels.data.length !== pixels.width * pixels.height * 4 ||
            !parseZoneAmbienceSpec(this.spec, this.spec.slug, pixels)) {
            this.failed = true; this.issues.push('Painting pixels or water specification unavailable'); return false;
        }
        const cache = paintingCache(this.scene.textures, painting);
        const fingerprint = JSON.stringify([this.spec, this.options.excludeHoleFoam ?? [], BALANCE.zoneAmbience.water]);
        const spots: WaterGlintSpot[] = [];
        for (const raster of iterateWaterRegions(this.spec, this.options.excludeHoleFoam)) {
            if (!this.valid()) return false;
            const bounds = raster.mask.bounds;
            if (!bounds) continue;
            // The mask is dropped after this pass; the glints keep only their spots.
            spots.push(...placeRegionGlints(pixels, raster, this.spec.slug));
            const { width, height, bytes } = waterAtlasSize(bounds, raster.region);
            if (!atlasFits(width, height)) {
                this.issues.push(`Atlas limit: ${raster.region.id}`); continue;
            }
            const releaseBudget = this.options.budget.reserve(bytes, 1, 0, 'authored');
            if (!releaseBudget) { this.issues.push(`Visit resource budget: ${raster.region.id}`); continue; }
            const id = `${fingerprint}:${raster.region.id}`;
            let atlas = cache.get(id);
            if (!atlas) {
                const key = `__zone-water-${serial++}`;
                try {
                    const frames = Array.from({ length: BALANCE.zoneAmbience.water.frameCount }, (_, frame) => bakeWaterFrame(pixels, raster, frame));
                    const strip = packWaterStrip(frames, bounds.w, bounds.h);
                    const texture = this.scene.textures.createCanvas(key, strip.width, height);
                    if (!texture) throw new Error('Water canvas unavailable');
                    const context = texture.getContext();
                    const image = context.createImageData(strip.width, height);
                    image.data.set(strip.data);
                    // Spray has its own tiny white frame in the same bounded texture.
                    if (height > bounds.h) {
                        for (let y = 0; y < BALANCE.zoneAmbience.water.spray.sizePx; y++) {
                            for (let x = 0; x < BALANCE.zoneAmbience.water.spray.sizePx; x++) {
                                image.data.fill(255, ((bounds.h + y) * strip.width + x) * 4, ((bounds.h + y) * strip.width + x) * 4 + 4);
                            }
                        }
                        texture.add('spray', 0, 0, bounds.h, BALANCE.zoneAmbience.water.spray.sizePx, BALANCE.zoneAmbience.water.spray.sizePx);
                    }
                    context.putImageData(image, 0, 0);
                    for (const [frame, rect] of strip.frames.entries()) texture.add(String(frame), 0, rect.x, rect.y, rect.w, rect.h);
                    texture.refresh();
                    atlas = { key, bytes, refs: 0 }; cache.set(id, atlas);
                } catch {
                    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
                    releaseBudget(); this.issues.push(`Atlas allocation: ${raster.region.id}`); continue;
                }
            }
            atlas.refs++;
            const held = atlas;
            let released = false;
            const release = () => {
                if (released) return;
                released = true; releaseBudget();
                held.refs--;
                if (!held.refs) { cache.delete(id); this.scene.textures.remove(held.key); }
                this.releases.delete(release);
            };
            this.releases.add(release);
            const sprite = this.scene.add.sprite(bounds.x, bounds.y, atlas.key, '0').setOrigin(0, 0)
                .setDepth(this.options.depth ?? this.options.presentation?.depth ?? DISTRICT_DEPTHS.animLayer).setName(`${this.spec.slug}:water:${raster.region.id}`);
            const layer = { sprite, region: raster.region, bytes, x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h };
            this.layers.push(layer);
            this.register(sprite, 'surface');
            sprite.once('destroy', () => {
                const index = this.layers.indexOf(layer);
                if (index >= 0) this.layers.splice(index, 1);
                // A region that stops animating stops glinting too.
                for (const glint of [...this.glints]) if (glint.spot.region === raster.region.id) this.destroyGlint(glint);
                // Particles sharing this atlas must go before its last holder releases it.
                for (const particle of [...this.spray]) if (particle.sprite.texture.key === held.key) particle.sprite.destroy();
                release();
            });
            if (raster.region.kind === 'falling' && raster.region.spray) this.addSpray(raster, atlas.key);
        }
        this.glintSpots = thinWaterGlints(spots, glintTuning.maxGlints);
        this.loaded = true;
        this.failed = this.layers.length === 0 && this.spec.water.length > 0;
        this.render();
        return this.layers.length > 0 || this.spec.water.length === 0;
    }

    private register(sprite: Phaser.GameObjects.Sprite, kind: 'surface' | 'actor'): void {
        const registration = this.dependencies.registerLighting?.({ sprite, kind, ...(kind === 'actor' ? { projectedShadow: false } : {}) });
        if (!registration) return;
        const release = () => { registration.destroy(); this.releases.delete(release); };
        this.releases.add(release); sprite.once('destroy', release);
    }
    private addSpray(raster: RasterWaterRegion, key: string): void {
        const footCount = raster.foot.reduce((total, value) => total + value, 0);
        if (!footCount) return;
        const tuning = BALANCE.zoneAmbience.water.spray;
        const count = Math.min(tuning.count, Math.ceil(tuning.ratePerSecond * tuning.lifetimeMs / 1000));
        let p = 0, seen = 0;
        for (let i = 0; i < count; i++) {
            const releaseBudget = this.options.budget.reserve(0, 0, 1);
            if (!releaseBudget) break;
            this.releases.add(releaseBudget);
            const target = Math.floor(i * footCount / count);
            while (p < raster.foot.length - 1 && (!raster.foot[p] || seen < target)) {
                if (raster.foot[p]) seen++;
                p++;
            }
            const x = p % raster.mask.width, y = Math.floor(p / raster.mask.width);
            const sprite = this.scene.add.sprite(x, y, key, 'spray').setDepth(this.options.depth ?? this.options.presentation?.depth ?? DISTRICT_DEPTHS.animLayer).setVisible(false);
            const particle = { sprite, x, y, phase: i / count };
            this.spray.push(particle);
            sprite.once('destroy', () => {
                const index = this.spray.indexOf(particle);
                if (index >= 0) this.spray.splice(index, 1);
                releaseBudget(); this.releases.delete(releaseBudget);
            });
            this.register(sprite, 'actor');
        }
    }
    update(deltaMs: number): void {
        if (!this.valid() || this.suspended || !this.loaded) return;
        // Accumulate elapsed time without throwing away long frames: partition independent.
        if (!this.dependencies.reducedMotion() && Number.isFinite(deltaMs) && deltaMs > 0) this.elapsedMs += deltaMs;
        this.render();
    }
    private render(): void {
        if (!this.valid() || this.suspended) return;
        const reduced = this.dependencies.reducedMotion();
        const frame = this.dependencies.lightingFrame();
        for (const layer of this.layers) {
            // Numeric zero selects Phaser's first atlas frame, which may be spray.
            layer.sprite.setFrame(String(reduced ? 0 : waterFrameIndex(this.elapsedMs, layer.region)));
            this.present(layer.sprite, layer.x, layer.y, layer.width, layer.height, true);
            if (!this.dependencies.registerLighting) layer.sprite.setTint(frame.tint);
        }
        const tuning = BALANCE.zoneAmbience.water.spray;
        for (const particle of this.spray) {
            const age = wrapWater(this.elapsedMs + particle.phase * tuning.lifetimeMs, tuning.lifetimeMs) / 1000;
            const fraction = age * 1000 / tuning.lifetimeMs;
            particle.sprite.setVisible(!reduced).setAlpha(tuning.opacity * (1 - fraction));
            const x = particle.x + Math.sin(particle.phase * Math.PI * 2) * tuning.speedPxPerSecond * age;
            const y = particle.y - tuning.speedPxPerSecond * age + tuning.gravityPxPerSecondSquared * age * age / 2;
            this.present(particle.sprite, x, y, tuning.sizePx, tuning.sizePx, !reduced, 0.5);
            if (!this.dependencies.registerLighting) particle.sprite.setTint(frame.tint);
        }
        this.renderGlints(frame.emissiveStrength, reduced);
    }

    /**
     * Made at the first frame with any emissive strength, for the live
     * quality, and remade when the quality moves. They do not register with
     * the lighting or take its tint: moonlight is what they are.
     */
    private renderGlints(emission: number, reduced: boolean): void {
        if (emission > 0) this.ensureGlints(zoneAmbienceQuality(this.dependencies));
        if (!this.glints.length) return;
        const { frames, armPx } = glintShape(this.glintQuality ?? 'full');
        for (const glint of this.glints) {
            const level = waterGlintLevel(glint.spot, this.elapsedMs, frames, reduced);
            const alpha = Math.min(1, Math.max(0, glintTuning.opacity * level * emission));
            const length = glintArmLength(level, armPx);
            const shown = alpha > 0 && this.glintInView(glint.spot, armPx);
            this.presentBar(glint.across, glint.spot, 1 + length * 2, 1, alpha, shown);
            this.presentBar(glint.down, glint.spot, 1, 1 + length * 2, alpha, shown && length > 0);
        }
    }
    private ensureGlints(quality: ZoneAmbienceQuality): void {
        if (this.glintQuality === quality) return;
        this.clearGlints();
        this.glintQuality = quality;
        const live = new Set(this.layers.map(layer => layer.region.id));
        const spots = glintsForQuality(this.glintSpots, quality).filter(spot => live.has(spot.region));
        if (!spots.length) return;
        if (!this.scene.textures.exists(WATER_GLINT_TEXTURE)) { this.note('Water glints: no white texture'); return; }
        const depth = this.options.glintDepth ?? this.options.presentation?.depth ?? DISTRICT_LIGHTING_DEPTHS.emissive;
        const bar = (spot: WaterGlintSpot, axis: string) => this.scene.add.sprite(spot.x, spot.y, WATER_GLINT_TEXTURE)
            .setOrigin(0.5, 0.5).setDepth(depth).setName(`${this.spec.slug}:water-glint:${spot.region}:${axis}`)
            .setBlendMode('ADD').setTint(glintTuning.colour).setAlpha(0).setVisible(false);
        for (const spot of spots) {
            const reserved = this.options.budget.reserve(0, 0, 2);
            if (!reserved) { this.note('Visit resource budget: water glints'); break; }
            let released = false;
            const release = () => { if (!released) { released = true; reserved(); this.releases.delete(release); } };
            this.releases.add(release);
            this.glints.push({ spot, across: bar(spot, 'across'), down: bar(spot, 'down'), release });
        }
    }
    private destroyGlint(glint: Glint): void {
        const index = this.glints.indexOf(glint);
        if (index >= 0) this.glints.splice(index, 1);
        glint.across.destroy(); glint.down.destroy(); glint.release();
    }
    private clearGlints(): void {
        for (const glint of [...this.glints]) this.destroyGlint(glint);
        this.glintQuality = null;
    }
    /** The whole plus at its longest, inside the presentation's crop; a glint is never drawn half cut. */
    private glintInView(spot: WaterGlintSpot, armPx: number): boolean {
        const crop = this.options.presentation?.crop;
        if (!crop) return true;
        return spot.x - armPx >= crop.x && spot.y - armPx >= crop.y &&
            spot.x + armPx + 1 <= crop.x + crop.width && spot.y + armPx + 1 <= crop.y + crop.height;
    }
    /** A `width` by `height` native-pixel bar centered on the spot's pixel. */
    private presentBar(sprite: Phaser.GameObjects.Sprite, spot: WaterGlintSpot, width: number, height: number, alpha: number, visible: boolean): void {
        const scale = this.options.presentation?.scale ?? 1;
        const point = projectZoneAmbiencePoint({ x: spot.x + 0.5, y: spot.y + 0.5 }, this.options.presentation);
        sprite.setPosition(point.x, point.y).setScale(width / WHITE_TEXTURE_PX * scale, height / WHITE_TEXTURE_PX * scale)
            .setAlpha(alpha).setVisible(visible);
    }
    private note(issue: string): void {
        if (!this.issues.includes(issue)) this.issues.push(issue);
    }
    private present(sprite: Phaser.GameObjects.Sprite, x: number, y: number, width: number, height: number,
        visible: boolean, origin = 0): void {
        const presentation = this.options.presentation;
        const point = projectZoneAmbiencePoint({ x, y }, presentation);
        const clip = clipZoneAmbienceSprite({ x: x - width * origin, y: y - height * origin, width, height }, presentation);
        sprite.setPosition(point.x, point.y).setScale(presentation?.scale ?? 1)
            .setCrop(clip.crop.x, clip.crop.y, clip.crop.width, clip.crop.height).setVisible(visible && clip.visible);
    }
    suspend(): void { if (!this.dead) this.suspended = true; }
    resume(): void { if (this.valid()) { this.suspended = false; this.render(); } }
    private clearOwned(): void {
        this.clearGlints();
        for (const particle of [...this.spray]) particle.sprite.destroy();
        for (const layer of [...this.layers]) layer.sprite.destroy();
        for (const release of [...this.releases]) release();
    }
    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.clearOwned();
        this.scene.events.off('update', this.tick);
        this.scene.events.off('sleep', this.sleep); this.scene.events.off('pause', this.sleep);
        this.scene.events.off('wake', this.wake); this.scene.events.off('resume', this.wake);
        this.scene.events.off('shutdown', this.shutdown); this.scene.events.off('destroy', this.shutdown);
    }
    diagnostics(): ZoneAmbienceDiagnostics {
        return { state: this.dead ? 'destroyed' : this.failed ? 'failed' : this.suspended ? 'suspended' : this.loaded ? 'ready' : 'loading',
            regionCount: this.layers.length, particleCount: this.spray.length + this.glints.length * 2, textureCount: this.layers.length,
            retainedBytes: this.layers.reduce((bytes, layer) => bytes + layer.bytes, 0), issues: [...this.issues] };
    }
}
