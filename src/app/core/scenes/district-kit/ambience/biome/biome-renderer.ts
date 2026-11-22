import type Phaser from 'phaser';
import { PMD_INFO } from '../../../../../shared/config/ui-colours.config';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { SheetLoaderService } from '../../../../services/sheet-loader/sheet-loader.service';
import { sheetTextureKey } from '../../../../../shared/lib/rendering/sheet-manifest';
import type { ZoneRegistryEntry } from '../../../../../shared/config/zones/zone-contract';
import type { ZoneAmbienceDependencies, ZoneAmbienceDiagnostics, ZoneAmbienceQuality, ZoneAmbienceRenderer, ZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec, zoneAmbienceQuality } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbiencePresentation } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { clipZoneAmbienceSprite, projectZoneAmbiencePoint } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../district-plumbing';
import type { ZoneAmbienceBudget } from '../water/index';
import { EMISSIVE_MOTES, NOCTURNAL_MOTES, selectBiome } from './biome-selection';
import type { BiomeEffect, BiomeSelection, MoteKind } from './biome-selection';

const tuning = BALANCE.zoneAmbience.biome;
const limits = BALANCE.zoneAmbience.limits;
let serial = 0;
export interface BiomeRendererOptions {
    row: Pick<ZoneRegistryEntry, 'source' | 'group' | 'tags' | 'slug'>;
    sheets: Pick<SheetLoaderService, 'get' | 'ensureLoaded' | 'frameNames'>;
    /** The visit owner's budget, shared with water. */
    budget: ZoneAmbienceBudget;
    alwaysDaytime?: () => boolean;
    /** Leaves, snow, dust and sheets; the presentation's, else `DISTRICT_DEPTHS.animLayer` (under the night's light map). */
    depth?: number;
    /** Embers and fireflies; the presentation's, else `DISTRICT_LIGHTING_DEPTHS.emissive` (over the night's light map). */
    glowDepth?: number;
    presentation?: ZoneAmbiencePresentation;
}
interface Motion { readonly speedPxPerSecond: number; readonly directionX: number; readonly directionY: number }
/** Each effect's drift; the rest (cave, relic, sea, sky, plains, swamp) keep the slow swamp drift they always had. */
const MOTION: Partial<Record<BiomeEffect, Motion>> = {
    forest: tuning.forest, ice: tuning.ice, desert: tuning.desert, volcano: tuning.volcano,
    beach: tuning.beach, badlands: tuning.badlands, mountain: tuning.mountain, isle: tuning.isle,
};
const moteColours: Partial<Record<MoteKind, string>> = {
    embers: `#${BALANCE.lighting.windows.topColour.toString(16).padStart(6, '0')}`,
    fireflies: `#${BALANCE.lighting.windows.bottomColour.toString(16).padStart(6, '0')}`,
    sand: `#${tuning.sandColour.toString(16).padStart(6, '0')}`,
};
interface Decoration {
    sprite: Phaser.GameObjects.Sprite;
    frames: readonly (string | number)[];
    width: number;
    height: number;
    phase: number;
    /** Its place in its pool; on Light, only every `lightMoteStride`-th mote draws. */
    slot: number;
    sheet: boolean;
    nocturnal: boolean;
    surface: boolean;
}
/** Presentation-only evenly distributed phases; no random stream or emitter. */
function fraction(value: number): number { return value - Math.floor(value); }

export class BiomeRenderer implements ZoneAmbienceRenderer {
    readonly ready: Promise<boolean>;
    private dead = false;
    private suspended = false;
    private loaded = false;
    private failed = false;
    /** Sheets wait for Full: a visit mounted on Light fetches none until the setting moves. */
    private sheetState: 'idle' | 'deferred' | 'loading' | 'done' = 'idle';
    private elapsedMs = 0;
    private bytes = 0;
    private textures = 0;
    private readonly decorations: Decoration[] = [];
    private readonly releases = new Set<() => void>();
    private readonly issues: string[] = [];
    private readonly selection: BiomeSelection | null;
    private readonly sleep = (): void => this.suspend();
    private readonly wake = (): void => this.resume();
    private readonly shutdown = (): void => this.destroy();
    private readonly tick = (_time: number, delta: number): void => this.update(delta);

    constructor(private readonly scene: Phaser.Scene, private readonly spec: ZoneAmbienceSpec,
        private readonly dependencies: ZoneAmbienceDependencies, private readonly options: BiomeRendererOptions) {
        this.spec = parseZoneAmbienceSpec(spec, spec.slug) ?? spec;
        this.selection = selectBiome(options.row, spec.biome);
        scene.events.on('update', this.tick);
        scene.events.on('sleep', this.sleep); scene.events.on('pause', this.sleep);
        scene.events.on('wake', this.wake); scene.events.on('resume', this.wake);
        scene.events.once('shutdown', this.shutdown); scene.events.once('destroy', this.shutdown);
        this.ready = this.prepare().catch(() => {
            this.failed = true; this.issues.push('Biome allocation failed'); this.clearOwned(); return false;
        });
    }
    private valid(): boolean {
        if (this.dead) return false;
        if (!this.dependencies.isVisitValid()) { this.destroy(); return false; }
        return true;
    }
    private reserve(bytes: number, textures = 0, particles = 0): (() => void) | null {
        const budget = this.options.budget.reserve(bytes, textures, particles);
        if (!budget) { this.issues.push('Visit resource budget'); return null; }
        this.bytes += bytes; this.textures += textures;
        let released = false;
        const release = () => {
            if (released) return;
            released = true; budget(); this.bytes -= bytes; this.textures -= textures; this.releases.delete(release);
        };
        this.releases.add(release); return release;
    }
    private async prepare(): Promise<boolean> {
        if (!this.valid()) return false;
        if (!parseZoneAmbienceSpec(this.spec, this.spec.slug)) {
            this.failed = true; this.issues.push('Invalid biome specification'); return false;
        }
        if (this.selection) {
            // Motes provide the sheet-miss fallback for volcano/sea; other misses preserve the painting.
            if (this.selection.motes) this.addMotes(this.selection.motes);
            if (this.selection.surface && this.spec.water.length) this.addSurface(this.selection.surface);
            if (this.selection.sheets.length) {
                if (zoneAmbienceQuality(this.dependencies) === 'light') this.sheetState = 'deferred';
                else if (!await this.loadSheets()) return false;
            }
        }
        if (!this.valid()) return false;
        this.loaded = true; this.render(); return true;
    }
    /** Resolves false only when the visit ended under it; a sheet that fails is an issue, never a failure. */
    private async loadSheets(): Promise<boolean> {
        const selection = this.selection;
        if (!selection) return true;
        this.sheetState = 'loading';
        for (const sheet of selection.sheets) {
            if (!this.valid()) return false;
            const entry = this.options.sheets.get('bg', sheet);
            if (!entry) { this.issues.push(`Missing sheet: ${sheet}`); continue; }
            const bytes = entry.width * entry.height * limits.retainedBytesPerPixel;
            if (entry.width > limits.maxAtlasDimension || entry.height > limits.maxAtlasDimension ||
                entry.width * entry.height > limits.maxAtlasPixels) { this.issues.push(`Sheet limit: ${sheet}`); continue; }
            const release = this.reserve(bytes, 1);
            if (!release) continue;
            let loaded = false;
            try { loaded = await this.options.sheets.ensureLoaded(this.scene, 'bg', sheet, tuning.fps); }
            catch { /* Missing decoration must not stop a visit. */ }
            // This object belongs to ONE visit. Destroying it permanently invalidates every await.
            if (!this.valid()) { release(); return false; }
            const frames = this.options.sheets.frameNames('bg', sheet);
            const key = sheetTextureKey('bg', sheet);
            if (!loaded || !frames.length || !this.scene.textures.exists(key)) {
                release(); this.issues.push(`Missing sheet: ${sheet}`); continue;
            }
            const count = Math.max(1, Math.floor(Math.min(tuning.particleCount, tuning.ratePerSecond) / selection.sheets.length));
            this.addPool(key, frames, entry.frame_width, entry.frame_height, count, true, false);
        }
        this.sheetState = 'done';
        return this.valid();
    }
    /** The setting moved to Full on a visit mounted on Light: fetch the sheets now, once. */
    private loadDeferredSheets(): void {
        this.loadSheets().then(live => { if (live) this.render(); }).catch(() => {
            this.sheetState = 'done'; this.issues.push('Biome sheet load failed');
        });
    }
    private ownTexture(width: number, height: number,
        paint: (context: CanvasRenderingContext2D) => void): string | null {
        if (width > limits.maxAtlasDimension || height > limits.maxAtlasDimension || width * height > limits.maxAtlasPixels) {
            this.issues.push('Biome atlas limit'); return null;
        }
        const release = this.reserve(width * height * limits.retainedBytesPerPixel, 1);
        if (!release) return null;
        const key = `__zone-biome-${serial++}`;
        try {
            const canvas = this.scene.textures.createCanvas(key, width, height);
            if (!canvas) throw new Error('Canvas unavailable');
            paint(canvas.getContext()); canvas.refresh();
            const remove = () => { this.scene.textures.remove(key); release(); this.releases.delete(remove); };
            this.releases.add(remove); return key;
        } catch {
            if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
            release(); this.issues.push('Biome texture allocation'); return null;
        }
    }
    private addMotes(kind: MoteKind): void {
        // A 3x3 ring or dot is geometry, not a new art asset.
        const size = tuning.sizePx * 3;
        const key = this.ownTexture(size, size, context => {
            context.fillStyle = moteColours[kind] ?? PMD_INFO;
            context.fillRect(0, 0, size, size);
            for (const x of [0, size - tuning.sizePx]) for (const y of [0, size - tuning.sizePx]) {
                context.clearRect(x, y, tuning.sizePx, tuning.sizePx);
            }
            if (kind === 'bubbles') context.clearRect(tuning.sizePx, tuning.sizePx, tuning.sizePx, tuning.sizePx);
        });
        if (!key) return;
        const count = Math.min(tuning.particleCount, Math.ceil(tuning.ratePerSecond * tuning.lifetimeMs / 1000));
        this.addPool(key, ['__BASE'], size, size, count, false, NOCTURNAL_MOTES.includes(kind), EMISSIVE_MOTES.includes(kind));
    }
    private addPool(key: string, frames: readonly (string | number)[], width: number, height: number,
        count: number, sheet: boolean, nocturnal: boolean, emissive = false): void {
        // What gives light draws over the night's light map; everything else stays under it.
        const depth = emissive
            ? this.options.glowDepth ?? this.options.presentation?.depth ?? DISTRICT_LIGHTING_DEPTHS.emissive
            : this.options.depth ?? this.options.presentation?.depth ?? DISTRICT_DEPTHS.animLayer;
        for (let i = 0; i < count; i++) {
            const release = this.reserve(0, 0, 1);
            if (!release) break;
            const sprite = this.scene.add.sprite(0, 0, key, frames[0]).setOrigin(0, 0)
                .setDepth(depth).setName(`${this.spec.slug}:biome:${key}`)
                .setVisible(false).setAlpha(0);
            this.hold({ sprite, frames, width, height, phase: i / count, slot: i, sheet, nocturnal, surface: false }, release, emissive);
        }
    }
    private hold(decoration: Decoration, release: () => void, emissive = false): void {
        this.decorations.push(decoration);
        const registration = this.dependencies.registerLighting?.({ sprite: decoration.sprite,
            kind: decoration.surface ? 'surface' : 'actor',
            ...(!decoration.surface ? { projectedShadow: false, emissive } : {}) });
        let removed = false;
        const remove = () => {
            if (removed) return;
            removed = true; registration?.destroy(); release();
            const index = this.decorations.indexOf(decoration);
            if (index >= 0) this.decorations.splice(index, 1);
            this.releases.delete(remove);
        };
        this.releases.add(remove); decoration.sprite.once('destroy', remove);
    }
    private addSurface(kind: 'caustics' | 'pulse'): void {
        const { width, height } = this.spec.painting;
        const count = kind === 'pulse' ? 1 : tuning.frameCount;
        const key = this.ownTexture(width, height * count, context => {
            for (let frame = 0; frame < count; frame++) {
                context.save(); context.translate(0, frame * height);
                for (const region of this.spec.water) {
                    context.save(); context.beginPath();
                    for (const ring of [region.outline, ...(region.holes ?? [])]) {
                        context.moveTo(ring[0].x, ring[0].y);
                        for (const point of ring.slice(1)) context.lineTo(point.x, point.y);
                        context.closePath();
                    }
                    context.clip('evenodd');
                    context.fillStyle = '#ffffff';
                    if (kind === 'pulse') context.fillRect(0, 0, width, height);
                    else for (let y = -tuning.wavelengthPx; y < height; y += tuning.wavelengthPx) {
                        context.fillRect(0, y + frame / count * tuning.wavelengthPx, width, tuning.sizePx);
                    }
                    context.restore();
                }
                context.restore();
            }
        });
        if (!key) return;
        const texture = this.scene.textures.get(key);
        for (let frame = 0; frame < count; frame++) texture.add(frame, 0, 0, frame * height, width, height);
        const sprite = this.scene.add.sprite(0, 0, key, 0).setOrigin(0, 0)
            .setDepth(this.options.depth ?? this.options.presentation?.depth ?? DISTRICT_DEPTHS.animLayer).setName(`${this.spec.slug}:biome:${kind}`)
            .setVisible(false).setAlpha(0);
        this.hold({ sprite, frames: Array.from({ length: count }, (_, i) => i), width, height,
            phase: 0, slot: 0, sheet: false, nocturnal: false, surface: true }, () => { /* Texture held until teardown. */ });
    }
    update(deltaMs: number): void {
        if (!this.valid() || this.suspended || !this.loaded) return;
        if (!this.dependencies.reducedMotion() && Number.isFinite(deltaMs) && deltaMs > 0) this.elapsedMs += deltaMs;
        this.render();
    }
    private render(): void {
        if (!this.valid() || this.suspended) return;
        const reduced = this.dependencies.reducedMotion();
        const lighting = this.dependencies.lightingFrame();
        const zoom = this.scene.cameras.main.zoom || 1;
        const { width, height } = this.spec.painting;
        const seconds = this.elapsedMs / 1000;
        const effect = this.selection?.effect;
        const motion = (effect && MOTION[effect]) ?? tuning.swamp;
        const quality = zoneAmbienceQuality(this.dependencies);
        if (quality === 'full' && this.sheetState === 'deferred') this.loadDeferredSheets();
        // Fireflies come out with the evening's lights, not at full dark.
        const evening = this.options.alwaysDaytime?.() ? 0 : Math.max(0, Math.min(1, lighting.emissiveStrength || 0));
        for (const item of this.decorations) {
            const frame = reduced ? 0 : Math.floor(seconds * (item.surface ? tuning.phaseRateHz * item.frames.length : tuning.fps)) % item.frames.length;
            item.sprite.setFrame(item.frames[frame]);
            const night = item.nocturnal ? evening : 1;
            const drawn = night > 0 && this.drawnAt(item, quality);
            const alpha = tuning.opacity * night / (item.sheet ? Math.min(tuning.particleCount, tuning.ratePerSecond) : 1);
            item.sprite.setVisible(drawn).setAlpha(reduced ? alpha / 2 : alpha);
            if (!this.dependencies.registerLighting) item.sprite.setTint(lighting.tint);
            if (item.surface) {
                if (!reduced && this.selection?.surface === 'pulse') item.sprite.setAlpha(alpha * (1 + Math.sin(seconds * tuning.phaseRateHz * Math.PI * 2)) / 2);
                this.present(item, 0, 0, 1, drawn);
                continue;
            }
            const scale = tuning.sizePx / zoom;
            // Reduced motion retains a restrained static distribution; no spawning or recycling.
            const distance = reduced ? 0 : seconds * motion.speedPxPerSecond / zoom;
            const x = fraction(item.phase * goldenRatio + distance * motion.directionX / width) * width;
            const rising = this.selection?.motes === 'bubbles' ? -1 : motion.directionY;
            const y = fraction(item.phase + distance * rising / height) * height;
            this.present(item, x, y, scale, drawn);
        }
    }
    /** Light: no sheet overlay, and one mote in `lightMoteStride`. Surfaces are not particles and stay. */
    private drawnAt(item: Decoration, quality: ZoneAmbienceQuality): boolean {
        if (quality !== 'light' || item.surface) return true;
        return !item.sheet && item.slot % tuning.lightMoteStride === 0;
    }
    private present(item: Decoration, x: number, y: number, scale: number, visible: boolean): void {
        const presentation = this.options.presentation;
        const point = projectZoneAmbiencePoint({ x, y }, presentation);
        // Preserve the district's painting-edge crop as well as the presentation crop.
        const clip = clipZoneAmbienceSprite({ x, y,
            width: Math.min(item.width * scale, this.spec.painting.width - x),
            height: Math.min(item.height * scale, this.spec.painting.height - y) }, presentation, scale);
        item.sprite.setPosition(point.x, point.y).setScale(scale * (presentation?.scale ?? 1))
            .setCrop(clip.crop.x, clip.crop.y, clip.crop.width, clip.crop.height).setVisible(visible && clip.visible);
    }
    suspend(): void { if (!this.dead) this.suspended = true; }
    resume(): void { if (this.valid()) { this.suspended = false; this.render(); } }
    private clearOwned(): void {
        for (const item of [...this.decorations]) item.sprite.destroy();
        for (const release of [...this.releases]) release();
    }
    destroy(): void {
        if (this.dead) return;
        this.dead = true; this.clearOwned();
        this.scene.events.off('update', this.tick);
        this.scene.events.off('sleep', this.sleep); this.scene.events.off('pause', this.sleep);
        this.scene.events.off('wake', this.wake); this.scene.events.off('resume', this.wake);
        this.scene.events.off('shutdown', this.shutdown); this.scene.events.off('destroy', this.shutdown);
    }
    diagnostics(): ZoneAmbienceDiagnostics {
        return { state: this.dead ? 'destroyed' : this.failed ? 'failed' : this.suspended ? 'suspended' : this.loaded ? 'ready' : 'loading',
            regionCount: this.decorations.filter(item => item.surface).length,
            particleCount: this.decorations.filter(item => !item.surface).length,
            textureCount: this.textures, retainedBytes: this.bytes, issues: [...this.issues] };
    }
}
// Irrational spacing avoids rows without borrowing randomness from combat.
const goldenRatio = (1 + Math.sqrt(5)) / 2;
