import type Phaser from 'phaser';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type {
    ZoneAmbienceDependencies, ZoneAmbienceDiagnostics, ZoneAmbienceQuality, ZoneAmbienceRenderer, ZoneAmbienceSpec, ZoneLavaRegion,
} from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec, zoneAmbienceQuality } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbiencePresentation } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { clipZoneAmbienceSprite, projectZoneAmbiencePoint } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { WATER_STRIP_GUTTER_PX } from '../../district-painted-water';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../district-plumbing';
import type { PixelBuffer } from '../../district-water-mask';
import { outlineAtlasBounds } from '../water/water-renderer';
import type { ZoneAmbienceBudget, ZoneAmbienceUse } from '../water/water-renderer';
import { bakeLavaFrame, bakeLavaGlow, lavaFrameIndex, lavaGlowLevel, lavaHotColor } from './lava-frame';
import { orderZoneLavaRegions, rasterLavaRegions } from './lava-regions';
import type { LavaBounds, RasterLavaRegion } from './lava-regions';

const limits = BALANCE.zoneAmbience.limits;
const tuning = BALANCE.zoneAmbience.lava;
/**
 * The surfaces' depth: in the painting's band, over the painting (0) and
 * under the water's animated strip (2) and everything that stands on the
 * ground. Not 0 itself, where a zone's live painting layer mounts later and
 * would draw over them.
 */
export const LAVA_SURFACE_DEPTH = DISTRICT_DEPTHS.below + 1;
/** Phaser's `FilterMode.LINEAR`: the halo is a soft gradient, stretched, and must not show its texels. */
const LINEAR_FILTER = 0;
let serial = 0;

/**
 * The bytes a sidecar's lava strip will hold at its larger quality, read from
 * the outlines alone (an upper bound: a mask never leaves its outline's box),
 * laid out as `buildSurfaces` lays them: one row per region, the widest
 * region's frames setting the width, rows the atlas limits refuse left out.
 */
export function lavaAtlasClaim(spec: Pick<ZoneAmbienceSpec, 'lava' | 'painting'>): number {
    const gutter = WATER_STRIP_GUTTER_PX, frames = Math.max(tuning.frameCount, tuning.lightFrameCount);
    const boxes = orderZoneLavaRegions(spec.lava ?? []).map(region => outlineAtlasBounds(region.outline, spec.painting))
        .filter(box => box.w > 0 && box.h > 0 && frames * (box.w + gutter) - gutter <= limits.maxAtlasDimension);
    const width = Math.max(0, ...boxes.map(box => frames * (box.w + gutter) - gutter));
    let height = 0;
    for (const box of boxes) {
        const bottom = (height ? height + gutter : 0) + box.h;
        if (bottom > limits.maxAtlasDimension || width * bottom > limits.maxAtlasPixels) continue;
        height = bottom;
    }
    return width * height * limits.retainedBytesPerPixel;
}

export interface LavaRendererOptions {
    /** Already-read painting pixels, or a reader; a quality change reads again rather than holding them. */
    pixels: PixelBuffer | (() => Promise<PixelBuffer | null>);
    /** The visit's budget, shared with water and biome. */
    budget: ZoneAmbienceBudget;
    /** The surfaces' depth; the presentation's, else `LAVA_SURFACE_DEPTH`. */
    depth?: number;
    /** The halos' depth; the presentation's, else `DISTRICT_LIGHTING_DEPTHS.emissive` (over the night's light map). */
    glowDepth?: number;
    presentation?: ZoneAmbiencePresentation;
}
interface LavaLayer { sprite: Phaser.GameObjects.Sprite; region: ZoneLavaRegion; row: number; bounds: LavaBounds; bytes: number }
interface LavaHalo { sprite: Phaser.GameObjects.Sprite; region: ZoneLavaRegion; size: number; x: number; y: number; width: number; height: number }

/**
 * A sidecar's `lava` over the painting (parent #4613 item 3): each region's
 * surface as a short strip baked from the painting's own pixels, and a soft
 * ADD halo whose strength follows the hour's emissive strength. One atlas
 * holds every region's strip (one texture whatever the region count) and one
 * small texture the halo. No tweens, RNG, per-frame uploads or new art.
 *
 * Neither the surfaces nor the halos register with the town lighting or take
 * its tint: lava gives light. On a light-map night (`ZoneNight`) the map
 * holds the lava outlines full-bright, so the surfaces under it keep their
 * color, and the halos stand over the map.
 */
export class LavaRenderer implements ZoneAmbienceRenderer {
    readonly ready: Promise<boolean>;
    private dead = false;
    private suspended = false;
    private loaded = false;
    private failed = false;
    private elapsedMs = 0;
    /** The quality the textures were built for; a different live one rebuilds them. */
    private built: ZoneAmbienceQuality | null = null;
    private frameCount: number = tuning.frameCount;
    private building = 0;
    private readonly issues: string[] = [];
    private readonly layers: LavaLayer[] = [];
    private readonly halos: LavaHalo[] = [];
    private readonly textures = new Map<string, number>();
    private readonly releases = new Set<() => void>();
    private readonly sleep = (): void => this.suspend();
    private readonly wake = (): void => this.resume();
    private readonly shutdown = (): void => this.destroy();
    private readonly tick = (_time: number, delta: number): void => this.update(delta);

    constructor(private readonly scene: Phaser.Scene, private readonly spec: ZoneAmbienceSpec,
        private readonly dependencies: ZoneAmbienceDependencies, private readonly options: LavaRendererOptions) {
        this.spec = parseZoneAmbienceSpec(spec, spec.slug) ?? spec;
        scene.events.on('update', this.tick);
        scene.events.on('sleep', this.sleep); scene.events.on('pause', this.sleep);
        scene.events.on('wake', this.wake); scene.events.on('resume', this.wake);
        scene.events.once('shutdown', this.shutdown); scene.events.once('destroy', this.shutdown);
        this.ready = this.prepare().catch(() => {
            this.failed = true; this.issues.push('Lava allocation or pixel read failed');
            this.clearOwned();
            return false;
        });
    }

    private valid(): boolean {
        if (this.dead) return false;
        if (!this.dependencies.isVisitValid()) { this.destroy(); return false; }
        return true;
    }
    private async readPixels(): Promise<PixelBuffer | null> {
        const pixels = typeof this.options.pixels === 'function' ? await this.options.pixels() : this.options.pixels;
        if (!pixels || pixels.data.length !== pixels.width * pixels.height * 4 ||
            !parseZoneAmbienceSpec(this.spec, this.spec.slug, pixels)) return null;
        return pixels;
    }
    private async prepare(): Promise<boolean> {
        if (!this.valid()) return false;
        const lava = this.spec.lava ?? [];
        if (!lava.length) { this.loaded = true; return true; }
        const quality = zoneAmbienceQuality(this.dependencies);
        const generation = ++this.building;
        const pixels = await this.readPixels();
        if (!this.valid() || generation !== this.building) return false;
        if (!pixels) { this.failed = true; this.issues.push('Painting pixels or lava specification unavailable'); return false; }
        this.build(pixels, quality);
        this.loaded = true;
        this.failed = this.layers.length === 0 && this.halos.length === 0;
        this.render();
        return !this.failed;
    }

    /** Reserve from the visit's budget; the release is held until teardown. */
    private reserve(bytes: number, textures: number, use: ZoneAmbienceUse): (() => void) | null {
        const release = this.options.budget.reserve(bytes, textures, 0, use);
        if (!release) return null;
        let released = false;
        const once = () => {
            if (released) return;
            released = true; release(); this.releases.delete(once);
        };
        this.releases.add(once);
        return once;
    }
    private ownTexture(key: string, width: number, height: number, bytes: number, data: Uint8ClampedArray, linear = false): Phaser.Textures.CanvasTexture {
        const texture = this.scene.textures.createCanvas(key, width, height);
        if (!texture) throw new Error('Lava canvas unavailable');
        this.textures.set(key, bytes);
        const remove = () => {
            if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
            this.textures.delete(key); this.releases.delete(remove);
        };
        this.releases.add(remove);
        try {
            const context = texture.getContext();
            const image = context.createImageData(width, height);
            image.data.set(data);
            context.putImageData(image, 0, 0);
            if (linear) texture.setFilter(LINEAR_FILTER);
            texture.refresh();
        } catch (error) { remove(); throw error; }
        return texture;
    }

    private build(pixels: PixelBuffer, quality: ZoneAmbienceQuality): void {
        this.built = quality;
        this.frameCount = quality === 'light' ? tuning.lightFrameCount : tuning.frameCount;
        const rasters = rasterLavaRegions(this.spec).filter(raster => raster.bounds);
        this.buildSurfaces(pixels, rasters);
        this.buildHalos(rasters, quality === 'light' ? tuning.glow.lightSizePx : tuning.glow.sizePx);
    }

    /**
     * One atlas, one row per region (its frames side by side, the water
     * strip's gutters between), each row reserved from the budget as it is
     * added: a region the atlas limits or the budget refuse is left as
     * painted, and the regions before it still animate.
     */
    private buildSurfaces(pixels: PixelBuffer, rasters: RasterLavaRegion[]): void {
        const gutter = WATER_STRIP_GUTTER_PX;
        const stripWidth = (raster: RasterLavaRegion) => this.frameCount * (raster.bounds!.w + gutter) - gutter;
        const fitting = rasters.filter(raster => {
            if (stripWidth(raster) <= limits.maxAtlasDimension) return true;
            this.issues.push(`Atlas limit: ${raster.region.id}`); return false;
        });
        const width = Math.max(0, ...fitting.map(stripWidth));
        const rows: { raster: RasterLavaRegion; y: number; bytes: number; release: () => void }[] = [];
        let height = 0;
        for (const raster of fitting) {
            const top = rows.length ? height + gutter : 0;
            const bottom = top + raster.bounds!.h;
            if (bottom > limits.maxAtlasDimension || width * bottom > limits.maxAtlasPixels) {
                this.issues.push(`Atlas limit: ${raster.region.id}`); continue;
            }
            const bytes = width * (bottom - height) * limits.retainedBytesPerPixel;
            const release = this.reserve(bytes, rows.length ? 0 : 1, 'authored');
            if (!release) { this.issues.push(`Visit resource budget: ${raster.region.id}`); continue; }
            rows.push({ raster, y: top, bytes, release });
            height = bottom;
        }
        if (!rows.length) return;
        const key = `__zone-lava-${serial++}`;
        const data = new Uint8ClampedArray(width * height * 4);
        for (const row of rows) {
            const { w, h } = row.raster.bounds!;
            const hot = lavaHotColor(pixels, row.raster);
            for (let frame = 0; frame < this.frameCount; frame++) {
                const baked = bakeLavaFrame(pixels, row.raster, frame, this.frameCount, hot);
                const x = frame * (w + gutter);
                for (let line = 0; line < h; line++) data.set(baked.subarray(line * w * 4, (line + 1) * w * 4), ((row.y + line) * width + x) * 4);
            }
        }
        let texture: Phaser.Textures.CanvasTexture;
        try {
            texture = this.ownTexture(key, width, height, rows.reduce((total, row) => total + row.bytes, 0), data);
        } catch {
            for (const row of rows) row.release();
            this.issues.push('Lava atlas allocation'); return;
        }
        for (const [index, row] of rows.entries()) {
            const { w, h } = row.raster.bounds!;
            for (let frame = 0; frame < this.frameCount; frame++) texture.add(`${index}:${frame}`, 0, frame * (w + gutter), row.y, w, h);
        }
        texture.refresh();
        for (const [index, row] of rows.entries()) {
            const bounds = row.raster.bounds!;
            const sprite = this.scene.add.sprite(bounds.x, bounds.y, key, `${index}:0`).setOrigin(0, 0)
                .setDepth(this.options.depth ?? this.options.presentation?.depth ?? LAVA_SURFACE_DEPTH)
                .setName(`${this.spec.slug}:lava:${row.raster.region.id}`);
            const layer = { sprite, region: row.raster.region, row: index, bounds, bytes: row.bytes };
            this.layers.push(layer);
            sprite.once('destroy', () => {
                const at = this.layers.indexOf(layer);
                if (at >= 0) this.layers.splice(at, 1);
            });
        }
    }

    /** One small disc texture, linear-filtered, stretched over each region's box plus a pad: a sprite per region, never a particle. */
    private buildHalos(rasters: RasterLavaRegion[], size: number): void {
        if (!rasters.length) return;
        const bytes = size * size * limits.retainedBytesPerPixel;
        const release = this.reserve(bytes, 1, 'decoration');
        if (!release) { this.issues.push('Visit resource budget: lava glow'); return; }
        const key = `__zone-lava-glow-${serial++}`;
        try {
            this.ownTexture(key, size, size, bytes, bakeLavaGlow(size), true);
        } catch {
            release(); this.issues.push('Lava glow allocation'); return;
        }
        const pad = tuning.glow.padPx;
        for (const raster of rasters) {
            const bounds = raster.bounds!;
            const sprite = this.scene.add.sprite(0, 0, key).setOrigin(0, 0)
                .setDepth(this.options.glowDepth ?? this.options.presentation?.depth ?? DISTRICT_LIGHTING_DEPTHS.emissive)
                .setName(`${this.spec.slug}:lava-glow:${raster.region.id}`)
                .setBlendMode('ADD').setTint(BALANCE.zoneNight.lava.colour).setAlpha(0).setVisible(false);
            const halo = { sprite, region: raster.region, size, x: bounds.x - pad, y: bounds.y - pad, width: bounds.w + pad * 2, height: bounds.h + pad * 2 };
            this.halos.push(halo);
            sprite.once('destroy', () => {
                const at = this.halos.indexOf(halo);
                if (at >= 0) this.halos.splice(at, 1);
            });
        }
    }

    update(deltaMs: number): void {
        if (!this.valid() || this.suspended || !this.loaded) return;
        if (this.built && zoneAmbienceQuality(this.dependencies) !== this.built) { void this.rebuild(); return; }
        // Accumulate elapsed time without throwing away long frames: partition independent.
        if (!this.dependencies.reducedMotion() && Number.isFinite(deltaMs) && deltaMs > 0) this.elapsedMs += deltaMs;
        this.render();
    }
    /** The video setting moved: drop this quality's textures and build the other's from a fresh read. */
    private async rebuild(): Promise<void> {
        const quality = zoneAmbienceQuality(this.dependencies);
        this.clearOwned();
        this.built = null;
        const generation = ++this.building;
        try {
            const pixels = await this.readPixels();
            if (!this.valid() || generation !== this.building) return;
            if (!pixels) throw new Error('Painting pixels unavailable');
            this.build(pixels, quality);
            this.render();
        } catch {
            // Never retried in a loop: the quality it was asked for is recorded as built, with nothing mounted.
            if (!this.dead && generation === this.building) { this.clearOwned(); this.built = quality; this.issues.push('Lava rebuild failed'); }
        }
    }
    private render(): void {
        if (!this.valid() || this.suspended) return;
        const reduced = this.dependencies.reducedMotion();
        const light = this.built === 'light';
        const frame = this.dependencies.lightingFrame();
        for (const layer of this.layers) {
            const index = reduced ? 0 : lavaFrameIndex(this.elapsedMs, layer.region, this.frameCount);
            layer.sprite.setFrame(`${layer.row}:${index}`);
            this.present(layer.sprite, layer.bounds.x, layer.bounds.y, layer.bounds.w, layer.bounds.h, 1, 1);
        }
        // Reduced motion and Light hold the halo steady: the hour still raises it, nothing flickers.
        const steady = reduced || light;
        const emission = frame.emissiveStrength * (steady ? 1 : frame.lightModulation);
        for (const halo of this.halos) {
            const level = steady ? 1 : lavaGlowLevel(halo.region, this.elapsedMs);
            const alpha = Math.min(1, Math.max(0, tuning.glow.opacity * (halo.region.glow ?? BALANCE.zoneNight.lava.glow) * emission * level));
            halo.sprite.setAlpha(alpha);
            this.present(halo.sprite, halo.x, halo.y, halo.width, halo.height, halo.width / halo.size, halo.height / halo.size, alpha > 0);
        }
    }
    /** Water's `present`, per axis: the halo stretches unevenly over its region's box. */
    private present(sprite: Phaser.GameObjects.Sprite, x: number, y: number, width: number, height: number,
        scaleX: number, scaleY: number, visible = true): void {
        const presentation = this.options.presentation;
        const point = projectZoneAmbiencePoint({ x, y }, presentation);
        const rectangle = { x, y, width, height };
        const across = clipZoneAmbienceSprite(rectangle, presentation, scaleX);
        const down = clipZoneAmbienceSprite(rectangle, presentation, scaleY);
        const scale = presentation?.scale ?? 1;
        sprite.setPosition(point.x, point.y).setScale(scaleX * scale, scaleY * scale)
            .setCrop(across.crop.x, down.crop.y, across.crop.width, down.crop.height).setVisible(visible && across.visible);
    }
    suspend(): void { if (!this.dead) this.suspended = true; }
    resume(): void { if (this.valid()) { this.suspended = false; this.render(); } }
    /** Sprites first, then the releases, so a texture outlives every sprite drawn from it. */
    private clearOwned(): void {
        for (const halo of [...this.halos]) halo.sprite.destroy();
        for (const layer of [...this.layers]) layer.sprite.destroy();
        for (const release of [...this.releases]) release();
    }
    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.building++;
        this.clearOwned();
        this.scene.events.off('update', this.tick);
        this.scene.events.off('sleep', this.sleep); this.scene.events.off('pause', this.sleep);
        this.scene.events.off('wake', this.wake); this.scene.events.off('resume', this.wake);
        this.scene.events.off('shutdown', this.shutdown); this.scene.events.off('destroy', this.shutdown);
    }
    diagnostics(): ZoneAmbienceDiagnostics {
        return { state: this.dead ? 'destroyed' : this.failed ? 'failed' : this.suspended ? 'suspended' : this.loaded ? 'ready' : 'loading',
            regionCount: this.layers.length, particleCount: 0, textureCount: this.textures.size,
            retainedBytes: [...this.textures.values()].reduce((total, bytes) => total + bytes, 0), issues: [...this.issues] };
    }
}
