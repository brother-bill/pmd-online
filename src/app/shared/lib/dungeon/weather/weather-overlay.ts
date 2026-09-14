import type Phaser from 'phaser';
import { BALANCE } from '../../../config/balance.config';
import {
    WEATHER_OVERLAYS,
    weatherTextureKey,
    type WeatherOverlaySpec,
} from '../../../config/weather-overlays.config';
import { sheetFrameName } from '../sheets/sheet-manifest';
import type { SheetLoaderService } from '../sheets/sheet-loader.service';
import type { WeatherType } from '../turn-system/dungeon-turn.store';

/**
 * The floor's weather, drawn (design doc 17).
 *
 * One `TileSprite` pinned to the camera above the entities and below the
 * HUD, scrolling slowly, crossfaded whenever the sky changes. Everything
 * here is presentation: the store owns which weather is up, the engine owns
 * what it does, and this layer is told.
 *
 * Two things are deliberate:
 *
 *  - **Scale is screen-relative, not world-relative.** The dungeon camera
 *    runs at zoom 5 (and the wheel takes it to 10), so a 16px raindrop
 *    drawn in world space would land on screen 80px tall. The tile scale
 *    is re-derived from the live zoom every frame, which keeps the weather
 *    the same size on screen while the player zooms the floor in and out.
 *  - **A load in flight never resurrects a dead sky.** `apply()` awaits the
 *    texture; a weather that changed (or a floor that ended) in the
 *    meantime bumps a generation counter and the late resolve is dropped.
 */

/** A resolved overlay texture: its key, and the atlas frames to cycle. */
export interface WeatherTextureRefs {
    key: string;
    /** Frame names in play order. One entry = a still backdrop. */
    frames: string[];
}

export interface WeatherOverlayDeps {
    scene: Phaser.Scene;
    /** Resolve a spec's texture; null when the art is unavailable (404). */
    ensureTexture(spec: WeatherOverlaySpec): Promise<WeatherTextureRefs | null>;
    /** Reduced-motion opt-out: overlay still shows, nothing moves. */
    reducedMotion?: boolean;
    /** Above entities (10) and the effect layers, below throws/labels. */
    depth?: number;
}

/** Above entities/effects, under the thrown-item and damage-number layers. */
export const WEATHER_OVERLAY_DEPTH = 2000;

/** Device px per texture px — see "scale is screen-relative" above. */
const PIXEL_SCALE = 2;

/** The canvas-generated edge darkener fog adds on top of its overlay. */
const VIGNETTE_TEXTURE = 'weather:vignette';
const VIGNETTE_SIZE = 256;

interface ActiveOverlay {
    sprite: Phaser.GameObjects.TileSprite;
    /**
     * The key of the ART, kept here rather than read back off the sprite:
     * a `TileSprite` renders through a canvas texture it makes for itself,
     * so `sprite.texture.key` is a UUID and the source is on
     * `displayTexture`. Tracking it is clearer than knowing that.
     */
    textureKey: string;
    spec: WeatherOverlaySpec;
    frames: string[];
    frameIndex: number;
    /** ms since the last frame flip. */
    frameElapsed: number;
}

export class WeatherOverlayLayer {
    private weather: WeatherType | null = null;
    private active?: ActiveOverlay;
    private vignette?: Phaser.GameObjects.Image;
    /** Bumped on every apply(); a stale async load compares against it. */
    private generation = 0;
    private lastZoom = 0;

    constructor(private readonly deps: WeatherOverlayDeps) {}

    /** The weather currently drawn (or being faded in). */
    current(): WeatherType | null {
        return this.weather;
    }

    /** The live overlay's art key — what the e2e probe reads. */
    activeTextureKey(): string | null {
        return this.active?.textureKey ?? null;
    }

    /**
     * Crossfade to `weather` (null clears the sky). A no-op when it is
     * already showing, so the scene can call this every frame off the
     * store's signal rather than diffing the value itself.
     */
    async apply(weather: WeatherType | null): Promise<void> {
        if (weather === this.weather) return;
        this.weather = weather;
        const generation = ++this.generation;

        this.fadeOutCurrent();
        if (!weather) return;

        const spec = WEATHER_OVERLAYS[weather];
        const texture = await this.deps.ensureTexture(spec);
        // The sky changed (or the floor ended) while the PNG was in flight.
        if (generation !== this.generation || !texture) return;

        this.mount(spec, texture, BALANCE.weatherOverlayAlpha[weather] ?? 0.35);
    }

    /**
     * Per-frame drift + frame cycling. `dtMs` is the scene's delta; under
     * reduced motion only the zoom tracking runs, so the overlay is a still
     * image over a floor that still scrolls under it.
     */
    update(dtMs: number): void {
        const overlay = this.active;
        if (!overlay) return;
        this.trackZoom();
        if (this.deps.reducedMotion) return;

        const scale = this.tileScale();
        const seconds = dtMs / 1000;
        // tilePosition is texture space: divide the px/sec drift by the tile
        // scale so the wind keeps the same speed ON SCREEN at every zoom.
        overlay.sprite.tilePositionX += (overlay.spec.scroll.x * seconds) / scale;
        overlay.sprite.tilePositionY += (overlay.spec.scroll.y * seconds) / scale;

        if (overlay.frames.length > 1) {
            overlay.frameElapsed += dtMs;
            const frameMs = 1000 / Math.max(1, overlay.spec.fps);
            // Advance by whole frames rather than one per call: a long
            // delta (a stalled tab, a heavy floor build) must not leave the
            // strip crawling for the next second to catch up.
            const steps = Math.floor(overlay.frameElapsed / frameMs);
            if (steps > 0) {
                overlay.frameElapsed -= steps * frameMs;
                overlay.frameIndex = (overlay.frameIndex + steps) % overlay.frames.length;
                overlay.sprite.setFrame(overlay.frames[overlay.frameIndex]);
            }
        }
    }

    /** Floor transitions and shutdown: take everything down at once. */
    destroy(): void {
        this.generation++;
        this.weather = null;
        this.active?.sprite.destroy();
        this.active = undefined;
        this.vignette?.destroy();
        this.vignette = undefined;
    }

    // ─── internals ───

    private mount(spec: WeatherOverlaySpec, texture: WeatherTextureRefs, alpha: number): void {
        const scene = this.deps.scene;
        const camera = scene.cameras.main;
        const depth = this.deps.depth ?? WEATHER_OVERLAY_DEPTH;
        // Sized at twice the viewport and pinned to the zoom's fixed point:
        // the camera scales it up with everything else, so any zoom >= 0.5
        // still covers the screen (the graypatch wash's idiom).
        const sprite = scene.add
            .tileSprite(
                camera.width / 2,
                camera.height / 2,
                camera.width * 2,
                camera.height * 2,
                texture.key,
                texture.frames[0],
            )
            .setOrigin(0.5, 0.5)
            .setScrollFactor(0)
            .setDepth(depth)
            .setBlendMode(spec.blend)
            .setAlpha(0)
            // A TileSprite's own texture key is a UUID, so the display-list
            // census (`__pmdTestApi.sceneSprites`) finds this by name.
            .setName(`weather:${texture.key}`);
        if (spec.tint !== undefined) sprite.setTint(spec.tint);

        this.active = {
            sprite,
            textureKey: texture.key,
            spec,
            frames: texture.frames,
            frameIndex: 0,
            frameElapsed: 0,
        };
        this.lastZoom = 0; // force the first tile-scale pass
        this.trackZoom();

        scene.tweens.add({
            targets: sprite,
            alpha,
            duration: BALANCE.weatherCrossfadeMs,
        });

        if (spec.vignette) this.mountVignette(depth + 1);
    }

    /**
     * Fog's second half: the screen edges go dark, so the floor reads as
     * "you can only see what is near you" without touching a single tile.
     * (Per-tile dimming is the parked darkness feature — not this.)
     */
    private mountVignette(depth: number): void {
        const scene = this.deps.scene;
        if (!ensureVignetteTexture(scene)) return;
        const camera = scene.cameras.main;
        const zoom = camera?.zoom || 1;
        this.vignette = scene.add
            .image(camera.width / 2, camera.height / 2, VIGNETTE_TEXTURE)
            .setScrollFactor(0)
            .setDepth(depth)
            .setAlpha(0)
            .setName(`weather:${VIGNETTE_TEXTURE}`);
        // Fitted HERE, not left to `trackZoom`: the zoom has not changed
        // since the overlay mounted, so the tracker would skip it and the
        // gradient would render at its own 256px size in the middle of the
        // screen instead of framing it.
        this.vignette.setDisplaySize(camera.width / zoom, camera.height / zoom);
        scene.tweens.add({
            targets: this.vignette,
            alpha: BALANCE.fogVignetteAlpha,
            duration: BALANCE.weatherCrossfadeMs,
        });
    }

    private fadeOutCurrent(): void {
        const dying = [this.active?.sprite, this.vignette].filter(
            (o): o is Phaser.GameObjects.TileSprite | Phaser.GameObjects.Image => !!o,
        );
        this.active = undefined;
        this.vignette = undefined;
        for (const target of dying) {
            this.deps.scene.tweens.add({
                targets: target,
                alpha: 0,
                duration: BALANCE.weatherCrossfadeMs,
                onComplete: () => target.destroy(),
            });
        }
    }

    private tileScale(): number {
        const zoom = this.deps.scene.cameras.main?.zoom || 1;
        return PIXEL_SCALE / zoom;
    }

    /**
     * The wheel and the pinch both change zoom mid-floor. Re-fit on change
     * only — `setTileScale` rebuilds the fill pattern, so doing it every
     * frame would be a per-frame canvas redraw for nothing.
     */
    private trackZoom(): void {
        const camera = this.deps.scene.cameras.main;
        const zoom = camera?.zoom || 1;
        if (zoom === this.lastZoom) return;
        this.lastZoom = zoom;
        const scale = PIXEL_SCALE / zoom;
        this.active?.sprite.setTileScale(scale, scale);
        // The vignette must frame the VISIBLE area exactly, so unlike the
        // oversized tile sheet it shrinks as the camera zooms in.
        this.vignette?.setDisplaySize(camera.width / zoom, camera.height / zoom);
    }
}

/**
 * Paint the vignette once into the texture registry: transparent in the
 * middle, opaque black at the corners. A canvas gradient rather than art —
 * it is a shape, not a picture, and the CDN has nothing like it.
 * Returns false when the registry can't make one (a fake scene in a spec).
 */
function ensureVignetteTexture(scene: Phaser.Scene): boolean {
    if (scene.textures?.exists?.(VIGNETTE_TEXTURE)) return true;
    try {
        const canvas = scene.textures?.createCanvas?.(VIGNETTE_TEXTURE, VIGNETTE_SIZE, VIGNETTE_SIZE);
        const ctx = canvas?.getContext();
        if (!canvas || !ctx) return false;
        const half = VIGNETTE_SIZE / 2;
        const gradient = ctx.createRadialGradient(half, half, half * 0.35, half, half, half);
        gradient.addColorStop(0, 'rgba(0,0,0,0)');
        gradient.addColorStop(0.6, 'rgba(0,0,0,0.35)');
        gradient.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, VIGNETTE_SIZE, VIGNETTE_SIZE);
        canvas.refresh();
        return true;
    } catch {
        return false;
    }
}

/**
 * Load the art a spec names and hand back its drawable key + frames.
 *
 * Both prefixes are atlases, loaded by their own loader from their own
 * manifest — `bg/` through `SheetLoaderService` since A7, `particle/`
 * through the loader the combat VFX already use. Neither branch knows a
 * filename, a frame width or (for `bg/`) a frame count: the manifest has
 * them, and the frames are named by the one scheme both generators emit.
 *
 * Resolves null for anything that 404s: weather is decoration on a floor
 * that is already running, and a missing overlay must never throw into it.
 */
export async function ensureWeatherTexture(
    scene: Phaser.Scene,
    spec: WeatherOverlaySpec,
    deps: {
        /** The `bg/` half — 404-tolerant, so a miss is `false`, not a throw. */
        sheets: Pick<SheetLoaderService, 'ensureLoaded' | 'frameNames'>;
        /** Load a `particle/` atlas (the rain sheet). False when missing. */
        ensureParticle(key: string): Promise<boolean>;
    },
): Promise<WeatherTextureRefs | null> {
    const key = weatherTextureKey(spec);

    if (spec.source === 'particle') {
        if (!(await deps.ensureParticle(spec.key))) return null;
        // The particle manifest is not exposed key-by-key, so this is the
        // one spec that still declares its own frame count.
        const frames = Math.max(1, spec.frames ?? 1);
        return { key, frames: Array.from({ length: frames }, (_, i) => sheetFrameName(key, 0, i)) };
    }

    // `fps` only keys the animation the loader registers alongside the
    // atlas; a TileSprite has no animation component and cycles its own
    // frames in `update()`.
    if (!(await deps.sheets.ensureLoaded(scene, 'bg', spec.key, spec.fps))) return null;
    return { key, frames: deps.sheets.frameNames('bg', spec.key) };
}
