import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    WEATHER_OVERLAYS,
    weatherLayerName,
    weatherTextureKey,
    type RainWeatherSpec,
    type SheetWeatherSpec,
} from '../../config/weather-overlays.config';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import type { WeatherType } from '../turn-system/dungeon-turn.store';
import type { RainField } from '../../../../shared/lib/weather/rain-field';
import { RainLayer } from '../../../../shared/lib/weather/rain-layer';

/**
 * The floor's weather, drawn (design doc 17).
 *
 * One layer pinned to the camera above the entities and below the HUD,
 * crossfaded whenever the sky changes: a scrolling `TileSprite` of `bg/` art
 * for six skies, and for rain a `Graphics` object the layer redraws from a
 * `RainField` each frame. Everything here is presentation. The store owns
 * which weather is up, the engine owns what it does, and this layer is told.
 *
 * Four things are deliberate:
 *
 *  - **Scale is screen-relative, not world-relative.** The dungeon camera
 *    runs at zoom 5 (and the wheel takes it to 10), so a 16px snowflake
 *    drawn in world space would land on screen 80px tall. The tile scale
 *    is re-derived from the live zoom every frame, which keeps the weather
 *    the same size on screen while the player zooms the floor in and out.
 *  - **A spec's `velocity` is what the player sees**: canvas px per second,
 *    `+y` down. `tilePosition` is the point of the art drawn at the
 *    sprite's corner, so the art moves the OTHER way, and it counts in
 *    art px, which are `PIXEL_SCALE` canvas px at every zoom. Before
 *    2026-11-10 the drift was added rather than subtracted, so every sky
 *    with a "falling" velocity rose, and it was divided by the tile scale
 *    rather than `PIXEL_SCALE`, so it ran `zoom` times too fast (5× at the
 *    default zoom, 10× zoomed in). `screenDrift()` is that sum.
 *  - **Weather belongs to the world, not the camera** (owner playtest
 *    2026-11-29: "the rain moves with the camera"). The layer is pinned to
 *    the camera so it always covers the view, but what it shows keeps to the
 *    floor: a tiled sky's fill is moved by the camera's scroll every frame
 *    (`scrollDrift`), and rain hands the camera's view to its field
 *    (`RainLayer`), so a drop falls where it was aimed while the camera
 *    follows the leader. That holds under reduced motion too: the camera
 *    moving is not motion the weather adds.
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
    /** Resolve a `bg/` sky's texture; null when the art is unavailable (404). */
    ensureTexture(spec: SheetWeatherSpec): Promise<WeatherTextureRefs | null>;
    /**
     * `prefers-reduced-motion`: a tiled sky still shows and stops moving,
     * and rain turns to its calm variant (`RainProfile.reducedMotion`).
     */
    reducedMotion?: boolean;
    /** Above entities (10) and the effect layers, below throws/labels. */
    depth?: number;
    /** Rain's [0, 1) stream. Presentation only, so `Math.random` by default. */
    random?: () => number;
}

/** Above entities/effects, under the thrown-item and damage-number layers. */
export const WEATHER_OVERLAY_DEPTH = 2000;

/** Canvas px per art px. See "scale is screen-relative" above. */
export const WEATHER_PIXEL_SCALE = 2;
const PIXEL_SCALE = WEATHER_PIXEL_SCALE;

/**
 * The `tilePosition` change that moves a tiled sky by `velocity` for
 * `seconds` ON SCREEN. Negated, because `tilePosition` names the art under
 * the sprite's corner; in art px, which are `pixelScale` canvas px at
 * every camera zoom.
 */
export function screenDrift(
    velocity: { x: number; y: number },
    seconds: number,
    pixelScale: number = PIXEL_SCALE,
): { x: number; y: number } {
    return {
        x: (-velocity.x * seconds) / pixelScale,
        y: (-velocity.y * seconds) / pixelScale,
    };
}

/**
 * The `tilePosition` change that keeps a tiled sky on the floor while the
 * camera scrolls by `scroll` world px at `zoom`: the floor moves
 * `-scroll * zoom` canvas px on screen, and the fill (in art px, the other
 * way round, as `screenDrift`) goes with it.
 */
export function scrollDrift(
    scroll: { x: number; y: number },
    zoom: number,
    pixelScale: number = PIXEL_SCALE,
): { x: number; y: number } {
    return { x: (scroll.x * zoom) / pixelScale, y: (scroll.y * zoom) / pixelScale };
}

/**
 * The `tilePosition` change that holds a tiled sky's art under the screen's
 * center while the camera zooms from `from` to `to`. The pattern is laid
 * from the sprite's top-left corner at `pixelScale / zoom` (art px under
 * sprite px), and the sprite is centered on the zoom's fixed point, so the
 * art under the center is `tilePosition + (size / 2) * zoom / pixelScale`;
 * the change cancels what the new zoom does to that sum.
 */
export function zoomAnchorDrift(
    size: { width: number; height: number },
    from: number,
    to: number,
    pixelScale: number = PIXEL_SCALE,
): { x: number; y: number } {
    return {
        x: ((size.width / 2) * (from - to)) / pixelScale,
        y: ((size.height / 2) * (from - to)) / pixelScale,
    };
}

/** Canvas px per art px for a tiled sky: its own, or the overlays' one scale. */
export function sheetPixelScale(spec: SheetWeatherSpec): number {
    return spec.pixelScale ?? PIXEL_SCALE;
}

/** The canvas-generated edge darkener fog adds on top of its overlay. */
const VIGNETTE_TEXTURE = 'weather:vignette';
const VIGNETTE_SIZE = 256;

interface TiledOverlay {
    kind: 'tiled';
    sprite: Phaser.GameObjects.TileSprite;
    /**
     * The key of the ART, kept here rather than read back off the sprite:
     * a `TileSprite` renders through a canvas texture it makes for itself,
     * so `sprite.texture.key` is a UUID and the source is on
     * `displayTexture`. Tracking it is clearer than knowing that.
     */
    textureKey: string;
    spec: SheetWeatherSpec;
    frames: string[];
    frameIndex: number;
    /** ms since the last frame flip. */
    frameElapsed: number;
    /** The camera's scroll at the last frame, so the fill keeps to the floor (`scrollDrift`). */
    scroll: { x: number; y: number };
}

interface RainOverlay {
    kind: 'rain';
    layer: RainLayer;
    spec: RainWeatherSpec;
}

type ActiveOverlay = TiledOverlay | RainOverlay;

export class WeatherOverlayLayer {
    private weather: WeatherType | null = null;
    private active?: ActiveOverlay;
    private vignette?: Phaser.GameObjects.Image;
    /** Rain fading out keeps falling until it is gone, rather than freezing mid-fade. */
    private readonly fadingRain = new Set<RainOverlay>();
    /** Bumped on every apply(); a stale async load compares against it. */
    private generation = 0;
    private lastZoom = 0;

    constructor(private readonly deps: WeatherOverlayDeps) {}

    /** The weather currently drawn (or being faded in). */
    current(): WeatherType | null {
        return this.weather;
    }

    /** The live tiled sky's art key. Rain is drawn, so it has none. */
    activeTextureKey(): string | null {
        return this.active?.kind === 'tiled' ? this.active.textureKey : null;
    }

    /** The live layer's display-list name (`weather:sheet:bg:Fog.1`, `weather:rain`). */
    activeLayerName(): string | null {
        return this.active ? weatherLayerName(this.active.spec) : null;
    }

    /** The live rain, for the spec and the probe; null under any other sky. */
    activeRain(): RainField | null {
        return this.active?.kind === 'rain' ? this.active.layer.field : null;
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
        const alpha = BALANCE.weatherOverlayAlpha[weather] ?? 0.35;
        // Rain is drawn: nothing to fetch, nothing that can 404.
        if (spec.source === 'procedural') {
            this.mountRain(spec, alpha);
            return;
        }
        const texture = await this.deps.ensureTexture(spec);
        // The sky changed (or the floor ended) while the PNG was in flight.
        if (generation !== this.generation || !texture) return;

        this.mount(spec, texture, alpha);
    }

    /**
     * Per-frame drift + frame cycling, or the rain's step and redraw.
     * `dtMs` is the scene's delta. Under reduced motion a tiled sky stops
     * drifting and cycling but still keeps to the floor as the camera
     * scrolls (that motion is the camera's), and rain falls in its calm
     * variant.
     */
    update(dtMs: number): void {
        for (const dying of this.fadingRain) dying.layer.update(dtMs);
        const overlay = this.active;
        if (!overlay) return;
        this.trackZoom();
        if (overlay.kind === 'rain') {
            overlay.layer.update(dtMs);
            return;
        }
        this.trackScroll(overlay);
        if (this.deps.reducedMotion) return;

        const drift = screenDrift(
            overlay.spec.velocity,
            dtMs / 1000,
            sheetPixelScale(overlay.spec),
        );
        overlay.sprite.tilePositionX += drift.x;
        overlay.sprite.tilePositionY += drift.y;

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
        this.layerObject(this.active)?.destroy();
        this.active = undefined;
        for (const dying of this.fadingRain) dying.layer.destroy();
        this.fadingRain.clear();
        this.vignette?.destroy();
        this.vignette = undefined;
    }

    // ─── internals ───

    private mount(spec: SheetWeatherSpec, texture: WeatherTextureRefs, alpha: number): void {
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
            .setName(weatherLayerName(spec));
        if (spec.tint !== undefined) sprite.setTint(spec.tint);

        this.active = {
            kind: 'tiled',
            sprite,
            textureKey: texture.key,
            spec,
            frames: texture.frames,
            frameIndex: 0,
            frameElapsed: 0,
            scroll: { x: camera.scrollX ?? 0, y: camera.scrollY ?? 0 },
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
     * Rain: a `RainLayer` (one `Graphics` pinned to the camera at `1 / zoom`,
     * its drops kept to the floor), mounted already falling and faded in.
     */
    private mountRain(spec: RainWeatherSpec, alpha: number): void {
        const layer = new RainLayer(this.deps.scene, {
            profile: spec.rain,
            velocity: spec.velocity,
            pixelScale: PIXEL_SCALE,
            random: this.deps.random ?? Math.random,
            reducedMotion: this.deps.reducedMotion,
            depth: this.deps.depth ?? WEATHER_OVERLAY_DEPTH,
            blend: spec.blend,
            alpha: 0,
            name: weatherLayerName(spec),
        });
        this.active = { kind: 'rain', layer, spec };
        this.lastZoom = 0; // force the first fit
        this.trackZoom();
        this.deps.scene.tweens.add({ targets: layer.graphics, alpha, duration: BALANCE.weatherCrossfadeMs });
    }

    private layerObject(
        overlay: ActiveOverlay | undefined,
    ): Phaser.GameObjects.TileSprite | Phaser.GameObjects.Graphics | undefined {
        if (!overlay) return undefined;
        return overlay.kind === 'tiled' ? overlay.sprite : overlay.layer.graphics;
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
        const rain = this.active?.kind === 'rain' ? this.active : undefined;
        const dying = [this.layerObject(this.active), this.vignette].filter(
            (
                o,
            ): o is
                | Phaser.GameObjects.TileSprite
                | Phaser.GameObjects.Graphics
                | Phaser.GameObjects.Image => !!o,
        );
        this.active = undefined;
        this.vignette = undefined;
        if (rain) this.fadingRain.add(rain);
        for (const target of dying) {
            this.deps.scene.tweens.add({
                targets: target,
                alpha: 0,
                duration: BALANCE.weatherCrossfadeMs,
                onComplete: () => {
                    if (rain?.layer.graphics === target) this.fadingRain.delete(rain);
                    target.destroy();
                },
            });
        }
    }

    /** Move a tiled sky's fill by what the camera scrolled since the last frame. */
    private trackScroll(overlay: TiledOverlay): void {
        const camera = this.deps.scene.cameras.main;
        const x = camera.scrollX ?? 0;
        const y = camera.scrollY ?? 0;
        if (x === overlay.scroll.x && y === overlay.scroll.y) return;
        const drift = scrollDrift(
            { x: x - overlay.scroll.x, y: y - overlay.scroll.y },
            camera.zoom || 1,
            sheetPixelScale(overlay.spec),
        );
        overlay.scroll = { x, y };
        overlay.sprite.tilePositionX += drift.x;
        overlay.sprite.tilePositionY += drift.y;
    }

    /**
     * The wheel and the pinch both change zoom mid-floor, and a boss scene
     * eases it. Re-fit on change only — `setTileScale` rebuilds the fill
     * pattern, so doing it every frame would be a per-frame canvas redraw
     * for nothing.
     *
     * The re-fit keeps the sky over the floor (owner playtest 2026-11-29:
     * "the clouds in dungeons also move with the camera"). A tile sprite's
     * pattern is laid from its top-left corner, so a new tile scale alone
     * slid the whole fill across the screen (`zoomAnchorDrift`): one wheel
     * step jumped the clouds, and a scene's zoom ease swept them past the
     * floor. The fill is moved back so the art under the screen's center,
     * the zoom's fixed point and so the one world point a zoom never moves,
     * stays where it was.
     */
    private trackZoom(): void {
        const camera = this.deps.scene.cameras.main;
        const zoom = camera?.zoom || 1;
        if (zoom === this.lastZoom) return;
        const previous = this.lastZoom;
        this.lastZoom = zoom;
        const scale =
            (this.active?.kind === 'tiled' ? sheetPixelScale(this.active.spec) : PIXEL_SCALE) /
            zoom;
        if (this.active?.kind === 'tiled') {
            const sprite = this.active.sprite;
            if (previous > 0) {
                const drift = zoomAnchorDrift(
                    { width: sprite.width, height: sprite.height },
                    previous,
                    zoom,
                    sheetPixelScale(this.active.spec),
                );
                sprite.tilePositionX += drift.x;
                sprite.tilePositionY += drift.y;
            }
            sprite.setTileScale(scale, scale);
        }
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
        const canvas = scene.textures?.createCanvas?.(
            VIGNETTE_TEXTURE,
            VIGNETTE_SIZE,
            VIGNETTE_SIZE,
        );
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
 * Load the art a `bg/` sky names and hand back its drawable key + frames.
 *
 * `SheetLoaderService` loads it from `bg/manifest.json` (A7), like every
 * other sheet category. Nothing here knows a filename, a frame width or a
 * frame count: the manifest has them, and the frames are named by the one
 * scheme its generator emits.
 *
 * Resolves null for anything that 404s: weather is decoration on a floor
 * that is already running, and a missing overlay must never throw into it.
 */
export async function ensureWeatherTexture(
    scene: Phaser.Scene,
    spec: SheetWeatherSpec,
    deps: {
        /** 404-tolerant, so a miss is `false`, not a throw. */
        sheets: Pick<SheetLoaderService, 'ensureLoaded' | 'frameNames'>;
    },
): Promise<WeatherTextureRefs | null> {
    // `fps` only keys the animation the loader registers alongside the
    // atlas; a TileSprite has no animation component and cycles its own
    // frames in `update()`.
    if (!(await deps.sheets.ensureLoaded(scene, 'bg', spec.key, spec.fps))) return null;
    return { key: weatherTextureKey(spec), frames: deps.sheets.frameNames('bg', spec.key) };
}
