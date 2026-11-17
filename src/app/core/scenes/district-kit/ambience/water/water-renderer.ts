import type Phaser from 'phaser';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ZoneAmbienceDependencies, ZoneAmbienceDiagnostics, ZoneAmbienceRenderer, ZoneAmbienceSpec, ZoneWaterRegion } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { packWaterStrip, WATER_STRIP_GUTTER_PX } from '../../district-painted-water';
import type { PixelBuffer } from '../../district-water-mask';
import type { ZoneAmbiencePresentation } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { clipZoneAmbienceSprite, projectZoneAmbiencePoint } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { DISTRICT_DEPTHS } from '../../district-plumbing';
import { bakeWaterFrame, waterFrameIndex, wrapWater } from './water-frame';
import { iterateWaterRegions } from './water-regions';
import type { RasterWaterRegion } from './water-regions';

const limits = BALANCE.zoneAmbience.limits;
/** Supply the SAME instance to every adapter in one visit, including future biome layers. */
export class ZoneAmbienceBudget {
    private bytes = 0;
    private textures = 0;
    private particles = 0;
    reserve(bytes: number, textures = 0, particles = 0): (() => void) | null {
        if (!Number.isFinite(bytes) || bytes < 0 || !Number.isInteger(textures) || textures < 0 ||
            !Number.isInteger(particles) || particles < 0 || this.bytes + bytes > limits.resourceBudgetBytes ||
            this.textures + textures > limits.maxTextures || this.particles + particles > limits.maxParticles) return null;
        this.bytes += bytes; this.textures += textures; this.particles += particles;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            this.bytes -= bytes; this.textures -= textures; this.particles -= particles;
        };
    }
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
}
interface CachedAtlas { key: string; bytes: number; refs: number }
interface WaterLayer { sprite: Phaser.GameObjects.Sprite; region: ZoneWaterRegion; bytes: number; x: number; y: number; width: number; height: number }
interface Spray { sprite: Phaser.GameObjects.Sprite; x: number; y: number; phase: number }
const caches = new WeakMap<object, WeakMap<object, Map<string, CachedAtlas>>>();
let serial = 0;
function paintingCache(registry: object, painting: object): Map<string, CachedAtlas> {
    let paintings = caches.get(registry);
    if (!paintings) { paintings = new WeakMap(); caches.set(registry, paintings); }
    let cache = paintings.get(painting);
    if (!cache) { cache = new Map(); paintings.set(painting, cache); }
    return cache;
}

/** No tweens, gameplay RNG, injected services, per-frame uploads or bitmap masks. */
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
        for (const raster of iterateWaterRegions(this.spec, this.options.excludeHoleFoam)) {
            if (!this.valid()) return false;
            const bounds = raster.mask.bounds;
            if (!bounds) continue;
            const width = BALANCE.zoneAmbience.water.frameCount * (bounds.w + WATER_STRIP_GUTTER_PX) - WATER_STRIP_GUTTER_PX;
            const height = bounds.h + (raster.region.kind === 'falling' && raster.region.spray ? BALANCE.zoneAmbience.water.spray.sizePx : 0);
            const bytes = width * height * limits.retainedBytesPerPixel;
            if (width > limits.maxAtlasDimension || height > limits.maxAtlasDimension || width * height > limits.maxAtlasPixels) {
                this.issues.push(`Atlas limit: ${raster.region.id}`); continue;
            }
            const releaseBudget = this.options.budget.reserve(bytes, 1);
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
                // Particles sharing this atlas must go before its last holder releases it.
                for (const particle of [...this.spray]) if (particle.sprite.texture.key === held.key) particle.sprite.destroy();
                release();
            });
            if (raster.region.kind === 'falling' && raster.region.spray) this.addSpray(raster, atlas.key);
        }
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
            regionCount: this.layers.length, particleCount: this.spray.length, textureCount: this.layers.length,
            retainedBytes: this.layers.reduce((bytes, layer) => bytes + layer.bytes, 0), issues: [...this.issues] };
    }
}
