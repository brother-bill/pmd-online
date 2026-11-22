import type Phaser from 'phaser';
import type { SheetLoaderService } from '../../../services/sheet-loader/sheet-loader.service';
import type { ZoneRegistryEntry } from '../../../../shared/config/zones/zone-contract';
import type { ZoneAmbienceDependencies, ZoneAmbienceDiagnostics, ZoneAmbienceRenderer, ZoneAmbienceSpec, ZonePaintingDimensions } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbiencePresentation } from '../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import type { PixelBuffer } from '../district-water-mask';
import { WaterRenderer, ZoneAmbienceBudget, waterAtlasClaim } from './water';
import { BiomeRenderer } from './biome';
import { LavaRenderer, lavaAtlasClaim } from './lava';

export interface DistrictAmbienceOptions {
    slug: string;
    sidecarUrl?: string;
    presentation?: ZoneAmbiencePresentation;
    biome?: Pick<ZoneRegistryEntry, 'source' | 'slug' | 'group' | 'tags'>;
}
export interface DistrictAmbienceArt {
    paintingKey: string;
    painting: ZonePaintingDimensions;
    pixels: (signal: AbortSignal) => Promise<PixelBuffer | null>;
    sheets: Pick<SheetLoaderService, 'get' | 'ensureLoaded' | 'frameNames'>;
    alwaysDaytime: () => boolean;
}

/** One visit-wide budget. Adapters own their event bindings; never tick them twice. */
export class DistrictAmbience {
    readonly ready: Promise<boolean>;
    private dead = false;
    private loaded = false;
    private failed = false;
    private parsed: ZoneAmbienceSpec | null = null;
    private readonly abort = new AbortController();
    private readonly renderers: ZoneAmbienceRenderer[] = [];
    private readonly issues: string[] = [];
    private readonly shutdown = (): void => this.destroy();

    constructor(private readonly scene: Phaser.Scene, private readonly options: DistrictAmbienceOptions,
        private readonly dependencies: ZoneAmbienceDependencies, private readonly art: DistrictAmbienceArt) {
        scene.events.once('shutdown', this.shutdown);
        scene.events.once('destroy', this.shutdown);
        this.ready = this.prepare().catch(() => {
            this.failed = true;
            this.issues.push('Ambience decoration unavailable');
            for (const renderer of this.renderers) renderer.destroy();
            return false;
        });
    }
    private valid(): boolean {
        if (this.dead) return false;
        if (!this.dependencies.isVisitValid()) { this.destroy(); return false; }
        return true;
    }
    private async prepare(): Promise<boolean> {
        let input: unknown = { version: 1, slug: this.options.slug, painting: this.art.painting, water: [] };
        if (this.options.sidecarUrl) {
            try {
                const response = await fetch(this.options.sidecarUrl, { signal: this.abort.signal });
                if (!this.valid()) return false;
                if (response.ok) {
                    try { input = await response.json() as unknown; }
                    catch { input = null; }
                }
                else if (response.status !== 404) this.issues.push('Ambience sidecar unavailable');
            } catch {
                if (!this.valid()) return false;
                this.issues.push('Ambience sidecar unavailable');
            }
        }
        if (!this.valid()) return false;
        const spec = parseZoneAmbienceSpec(input, this.options.slug, this.art.painting);
        if (!spec) {
            this.failed = true; this.issues.push('Invalid ambience sidecar'); return false;
        }
        this.parsed = spec;
        // The sidecar's own atlases are claimed before any adapter mounts:
        // the biome's motes reserve at once while the water still waits on the
        // painting's pixels, and must not take what an authored region needs.
        const budget = new ZoneAmbienceBudget(waterAtlasClaim(spec) + lavaAtlasClaim(spec));
        // Water and lava share the mount's one read of the painting. After
        // the mount, a lava rebuild (a video-setting change) reads afresh, so
        // the visit never holds the pixels.
        let mounting = true, shared: Promise<PixelBuffer | null> | undefined;
        const read = () => this.art.pixels(this.abort.signal);
        const pixels = () => mounting ? (shared ??= read()) : read();
        if (spec.water.length) this.renderers.push(new WaterRenderer(this.scene, spec, this.dependencies, {
            paintingKey: this.art.paintingKey, pixels, budget,
            presentation: this.options.presentation, depth: this.options.presentation?.depth,
        }));
        if (spec.lava?.length) this.renderers.push(new LavaRenderer(this.scene, spec, this.dependencies, {
            pixels, budget, presentation: this.options.presentation,
        }));
        if (this.options.biome) this.renderers.push(new BiomeRenderer(this.scene, spec, this.dependencies, {
            row: this.options.biome, sheets: this.art.sheets, budget, alwaysDaytime: this.art.alwaysDaytime,
            presentation: this.options.presentation, depth: this.options.presentation?.depth,
        }));
        const results = await Promise.all(this.renderers.map(renderer => renderer.ready));
        mounting = false; shared = undefined;
        if (!this.valid()) return false;
        this.loaded = true;
        this.failed = results.some(result => !result);
        return !this.failed;
    }
    /**
     * The sidecar as parsed for this visit, or null before it has been, when
     * it was invalid, or after `destroy`. The night and the lamps read THIS,
     * never a second fetch of the same file. A map with no sidecar URL gets
     * the empty spec its painting implies.
     */
    spec(): ZoneAmbienceSpec | null {
        return this.dead ? null : this.parsed;
    }
    destroy(): void {
        if (this.dead) return;
        this.dead = true; this.abort.abort();
        for (const renderer of this.renderers) renderer.destroy();
        this.scene.events.off('shutdown', this.shutdown);
        this.scene.events.off('destroy', this.shutdown);
    }
    diagnostics(): ZoneAmbienceDiagnostics {
        const rows = this.renderers.map(renderer => renderer.diagnostics());
        return {
            state: this.dead ? 'destroyed' : this.failed ? 'failed' : !this.loaded ? 'loading' :
                rows.some(row => row.state === 'suspended') ? 'suspended' : 'ready',
            regionCount: rows.reduce((n, row) => n + row.regionCount, 0),
            particleCount: rows.reduce((n, row) => n + row.particleCount, 0),
            textureCount: rows.reduce((n, row) => n + row.textureCount, 0),
            retainedBytes: rows.reduce((n, row) => n + row.retainedBytes, 0),
            issues: [...this.issues, ...rows.flatMap(row => row.issues)],
        };
    }
}

/** Re-read CORS pixels rather than risk tainting Phaser's original image canvas. */
export async function readAmbiencePixels(url: string, isCurrent: () => boolean, signal?: AbortSignal): Promise<PixelBuffer | null> {
    let bitmap: ImageBitmap | undefined;
    try {
        const response = await fetch(url, { mode: 'cors', signal });
        if (!response.ok || !isCurrent()) return null;
        bitmap = await createImageBitmap(await response.blob());
        if (!isCurrent()) return null;
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return null;
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height);
    } catch { return null; }
    finally { bitmap?.close(); }
}
