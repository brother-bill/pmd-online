import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// The loader half reaches `SheetLoaderService`, which imports Phaser for its
// event names — and real Phaser cannot be imported under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { BALANCE } from '../../../../shared/config/balance.config';
import { AssetService } from '../../../../core/services/asset.service';
import {
    WEATHER_OVERLAYS,
    weatherLayerName,
    weatherTextureKey,
    type SheetWeatherSpec,
} from '../../config/weather-overlays.config';
import { sheetFrameName } from '../../../../shared/lib/rendering/sheet-manifest';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import BG_MANIFEST from '../../../../../testing/fixtures/bg-manifest.json';
import type { WeatherType } from '../turn-system/dungeon-turn.store';
import { mulberry32 } from '@singularity/pmd-contracts';
import {
    ensureWeatherTexture,
    screenDrift,
    scrollDrift,
    sheetPixelScale,
    WeatherOverlayLayer,
    WEATHER_OVERLAY_DEPTH,
    WEATHER_PIXEL_SCALE,
    zoomAnchorDrift,
    type WeatherOverlayDeps,
} from './weather-overlay';
import { RainField, wrapInto } from '../../../../shared/lib/weather/rain-field';

/**
 * The weather layer (doc 17) — the half that can be tested without a GPU:
 * that a sky mounts the art its spec names, at the depth and alpha the
 * balance table says, that a change crossfades instead of cutting, that a
 * load finishing AFTER the weather moved on does not resurrect it, and that
 * reduced motion freezes the drift without hiding the overlay.
 *
 * The scene is a local double rather than `phaser-scene.fake`: that one is
 * shaped for the sprite/animation stack (`add.sprite`, atlases, the loader)
 * and this layer touches a different slice — `add.tileSprite`, the camera,
 * and tweens that must be inspectable mid-flight. The `ensureWeatherTexture`
 * block at the bottom is the other way round: it drives a REAL
 * `SheetLoaderService` over the real `bg/manifest.json`, which is the joint
 * ticket A7 created and the one a double cannot check — a `WEATHER_OVERLAYS`
 * key that the manifest does not list is a floor with no weather on it.
 */

/**
 * The frames the loader hands back for a spec, off the real manifests. Not
 * typed: a bg key's frame count lives in `bg/manifest.json` (A7), and typing
 * 16 next to `Snow.16` here is exactly the duplication the ticket removed.
 */
function framesFor(spec: SheetWeatherSpec): string[] {
    const count = BG_MANIFEST.sheets.find(sheet => sheet.key === spec.key)?.frames_per_row ?? 0;
    return Array.from({ length: count }, (_, i) => sheetFrameName(spec.key, 0, i));
}

interface FakeTileSprite {
    /**
     * Phaser's own shape, and the trap this spec exists to keep sprung: a
     * TileSprite renders through a canvas texture it creates for ITSELF, so
     * `texture.key` is a UUID and the art it was built from is
     * `displayTexture.key`. A double that put the art in `texture` let a
     * green spec ship a layer no display-list probe could find.
     */
    texture: { key: string };
    displayTexture: { key: string };
    name: string;
    frame: string | number | undefined;
    alpha: number;
    depth: number;
    blend: string;
    tint?: number;
    scrollFactor: number;
    tilePositionX: number;
    tilePositionY: number;
    tileScaleX: number;
    /** The size it was built at (a tile sprite's own, never refitted). */
    width: number;
    height: number;
    destroyed: boolean;
    /** Every `setFrame` call — the constructor's frame is NOT one. */
    frameSets: (string | number)[];
    setOrigin(): FakeTileSprite;
    setScrollFactor(v: number): FakeTileSprite;
    setDepth(v: number): FakeTileSprite;
    setBlendMode(v: string): FakeTileSprite;
    setAlpha(v: number): FakeTileSprite;
    setTint(v: number): FakeTileSprite;
    setTileScale(x: number, y: number): FakeTileSprite;
    setName(name: string): FakeTileSprite;
    setFrame(frame: string | number): FakeTileSprite;
    setDisplaySize(w: number, h: number): FakeTileSprite;
    destroy(): void;
}

/** The rain's one `Graphics`: every stroke of the LAST redraw, in its local px. */
interface FakeGraphics {
    kind: 'graphics';
    name: string;
    alpha: number;
    depth: number;
    blend: string;
    scrollFactor: number;
    x: number;
    y: number;
    scale: number;
    destroyed: boolean;
    lines: { x1: number; y1: number; x2: number; y2: number; alpha: number }[];
    rings: { x: number; y: number; w: number; h: number; alpha: number }[];
}

interface PendingTween {
    targets: { alpha: number };
    alpha: number;
    duration: number;
    onComplete?: () => void;
}

interface FakeScene {
    scene: WeatherOverlayDeps['scene'];
    /** Every tileSprite/image handed out, in order. */
    objects: FakeTileSprite[];
    /** Every graphics handed out (rain), in order. */
    graphics: FakeGraphics[];
    tweens: PendingTween[];
    /** Run every queued tween to its end value. */
    settleTweens(): void;
    setZoom(zoom: number): void;
    /** Move the camera, as following the leader does. */
    scrollBy(x: number, y: number): void;
}

function fakeScene(): FakeScene {
    const objects: FakeTileSprite[] = [];
    const graphics: FakeGraphics[] = [];
    const tweens: PendingTween[] = [];
    const camera = { width: 800, height: 450, zoom: 5, scrollX: 0, scrollY: 0 };

    let uuid = 0;
    const makeObject = (
        key: string,
        frame: string | number | undefined,
        tiled: boolean,
        size: { width: number; height: number } = { width: 0, height: 0 },
    ): FakeTileSprite => {
        const object: FakeTileSprite = {
            // Images keep their key; tile sprites get Phaser's UUID canvas.
            texture: { key: tiled ? `tilesprite-uuid-${++uuid}` : key },
            displayTexture: { key },
            name: '',
            frame,
            alpha: 1,
            depth: 0,
            blend: 'NORMAL',
            scrollFactor: 1,
            tilePositionX: 0,
            tilePositionY: 0,
            tileScaleX: 1,
            width: size.width,
            height: size.height,
            destroyed: false,
            frameSets: [],
            setOrigin: () => object,
            setScrollFactor: v => ((object.scrollFactor = v), object),
            setDepth: v => ((object.depth = v), object),
            setBlendMode: v => ((object.blend = v), object),
            setAlpha: v => ((object.alpha = v), object),
            setTint: v => ((object.tint = v), object),
            setTileScale: x => ((object.tileScaleX = x), object),
            setName: n => ((object.name = n), object),
            setFrame: f => ((object.frame = f), object.frameSets.push(f), object),
            setDisplaySize: () => object,
            destroy: () => void (object.destroyed = true),
        };
        objects.push(object);
        return object;
    };

    const scene = {
        cameras: { main: camera },
        add: {
            tileSprite: (
                _x: number,
                _y: number,
                width: number,
                height: number,
                key: string,
                frame?: string | number,
            ) => makeObject(key, frame, true, { width, height }),
            image: (_x: number, _y: number, key: string) => makeObject(key, undefined, false),
            graphics: () => {
                let style = 1;
                const g: FakeGraphics & Record<string, unknown> = {
                    kind: 'graphics',
                    name: '',
                    alpha: 1,
                    depth: 0,
                    blend: 'NORMAL',
                    scrollFactor: 1,
                    x: 0,
                    y: 0,
                    scale: 1,
                    destroyed: false,
                    lines: [],
                    rings: [],
                };
                Object.assign(g, {
                    setScrollFactor: (v: number) => ((g.scrollFactor = v), g),
                    setDepth: (v: number) => ((g.depth = v), g),
                    setBlendMode: (v: string) => ((g.blend = v), g),
                    setAlpha: (v: number) => ((g.alpha = v), g),
                    setName: (n: string) => ((g.name = n), g),
                    setPosition: (x: number, y: number) => ((g.x = x), (g.y = y), g),
                    setScale: (v: number) => ((g.scale = v), g),
                    clear: () => ((g.lines = []), (g.rings = []), g),
                    lineStyle: (_w: number, _c: number, a = 1) => ((style = a), g),
                    lineBetween: (x1: number, y1: number, x2: number, y2: number) => (
                        g.lines.push({ x1, y1, x2, y2, alpha: style }), g
                    ),
                    strokeEllipse: (x: number, y: number, w: number, h: number) => (
                        g.rings.push({ x, y, w, h, alpha: style }), g
                    ),
                    destroy: () => void (g.destroyed = true),
                });
                graphics.push(g);
                return g;
            },
        },
        tweens: {
            add: (config: PendingTween) => (tweens.push(config), config),
        },
        // No canvas registry in the double: the vignette is expected to
        // degrade to "no vignette", never to throw.
        textures: { exists: () => false, createCanvas: () => null },
    } as unknown as WeatherOverlayDeps['scene'];

    return {
        scene,
        objects,
        graphics,
        tweens,
        settleTweens() {
            for (const tween of tweens.splice(0)) {
                tween.targets.alpha = tween.alpha;
                tween.onComplete?.();
            }
        },
        setZoom(zoom: number) {
            camera.zoom = zoom;
        },
        scrollBy(x: number, y: number) {
            camera.scrollX += x;
            camera.scrollY += y;
        },
    };
}

/** A layer whose textures resolve instantly, one frame per spec frame. */
function makeLayer(
    options: {
        reducedMotion?: boolean;
        ensureTexture?: WeatherOverlayDeps['ensureTexture'];
    } = {},
) {
    const fake = fakeScene();
    const ensureTexture =
        options.ensureTexture ??
        (async (spec: SheetWeatherSpec) => ({
            key: weatherTextureKey(spec),
            frames: framesFor(spec),
        }));
    const layer = new WeatherOverlayLayer({
        scene: fake.scene,
        ensureTexture,
        reducedMotion: options.reducedMotion,
        // A replayable stream, so a rain assertion is about the rules, not luck.
        random: mulberry32(17),
    });
    return { fake, layer };
}

/** The live (non-destroyed) overlay objects: tile sprites, images, rain. */
function live(fake: FakeScene): (FakeTileSprite | FakeGraphics)[] {
    return [...fake.objects, ...fake.graphics].filter(o => !o.destroyed);
}

/** The live tiled sprite (a `bg/` sky). */
function tiled(fake: FakeScene): FakeTileSprite {
    const sprite = fake.objects.find(o => !o.destroyed);
    if (!sprite) throw new Error('no tiled sky mounted');
    return sprite;
}

const ALL_WEATHERS = Object.keys(WEATHER_OVERLAYS) as WeatherType[];
const SHEET_WEATHERS = ALL_WEATHERS.filter(w => WEATHER_OVERLAYS[w].source === 'bg');

/** A bg sky's spec, narrowed. */
function sheetSpec(w: WeatherType): SheetWeatherSpec {
    const spec = WEATHER_OVERLAYS[w];
    if (spec.source !== 'bg') throw new Error(`${w} is not a bg sky`);
    return spec;
}

describe('every weather has a layer', () => {
    it.each(ALL_WEATHERS)('%s mounts one camera-fixed layer above the floor', async w => {
        const { fake, layer } = makeLayer();
        await layer.apply(w);
        fake.settleTweens();

        const [object] = live(fake);
        expect(object).toBeDefined();
        // Named, because a probe cannot find a tile sprite (or rain) by texture key.
        expect(object.name).toBe(weatherLayerName(WEATHER_OVERLAYS[w]));
        expect(layer.activeLayerName()).toBe(object.name);
        expect(object.scrollFactor).toBe(0);
        expect(object.depth).toBe(WEATHER_OVERLAY_DEPTH);
        expect(object.blend).toBe(WEATHER_OVERLAYS[w].blend);
        expect(object.alpha).toBe(BALANCE.weatherOverlayAlpha[w]);
    });

    it.each(SHEET_WEATHERS)('%s tiles its own bg/ art', async w => {
        const { fake, layer } = makeLayer();
        await layer.apply(w);
        const sprite = tiled(fake);
        expect(sprite.displayTexture.key).toBe(weatherTextureKey(sheetSpec(w)));
        expect(layer.activeTextureKey()).toBe(sprite.displayTexture.key);
        expect(sprite.name).toBe(`weather:${weatherTextureKey(sheetSpec(w))}`);
    });

    it('rain is drawn, not tiled: no texture asked for, one graphics object', async () => {
        const ensureTexture = vi.fn(async () => null);
        const { fake, layer } = makeLayer({ ensureTexture });
        await layer.apply('rain');
        expect(ensureTexture).not.toHaveBeenCalled();
        expect(fake.objects).toHaveLength(0); // no tile sprite of splashes
        expect(fake.graphics).toHaveLength(1);
        expect(fake.graphics[0].name).toBe('weather:rain');
        expect(layer.activeTextureKey()).toBeNull();
        expect(layer.activeRain()).not.toBeNull();
    });

    it('names a manifest key for each sky, in the sheet loader namespace', () => {
        // Every bg sky is a key `bg/manifest.json` really lists (A7) — the
        // check the old filename table could not make.
        const bgKeys = BG_MANIFEST.sheets.map(sheet => sheet.key);
        for (const w of SHEET_WEATHERS) {
            const spec = sheetSpec(w);
            expect(bgKeys, spec.key).toContain(spec.key);
            expect(weatherTextureKey(spec)).toBe(`sheet:bg:${spec.key}`);
            // The count is the manifest's to state, never the config's.
            expect('frames' in spec).toBe(false);
        }
        // Rain has no bg art, and its particle stand-in (Rain.None) is one
        // drop's landing, which tiled into a wallpaper of splashes. It is drawn.
        expect(WEATHER_OVERLAYS.rain.source).toBe('procedural');
        expect(SHEET_WEATHERS).toHaveLength(ALL_WEATHERS.length - 1);
    });

    it('fades in over the crossfade, from fully transparent', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('sandstorm');
        expect(fake.objects[0].alpha).toBe(0); // nothing pops in at full strength
        expect(fake.tweens[0].duration).toBe(BALANCE.weatherCrossfadeMs);
        expect(fake.tweens[0].alpha).toBe(BALANCE.weatherOverlayAlpha.sandstorm);
    });
});

describe('changing the sky crossfades', () => {
    it('fades the old overlay out while the new one fades in, then drops it', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('rain');
        fake.settleTweens();
        const rain = fake.graphics[0];

        await layer.apply('sunny');
        // Both are on screen at once — that IS the crossfade.
        expect(live(fake)).toHaveLength(2);
        expect(fake.tweens.some(t => t.targets === rain && t.alpha === 0)).toBe(true);
        expect(fake.tweens.every(t => t.duration === BALANCE.weatherCrossfadeMs)).toBe(true);

        fake.settleTweens();
        expect(rain.destroyed).toBe(true);
        expect(live(fake)).toHaveLength(1);
        expect(layer.activeTextureKey()).toBe(weatherTextureKey(sheetSpec('sunny')));
    });

    it('clearing the weather takes the overlay down and leaves nothing behind', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('hail');
        fake.settleTweens();

        await layer.apply(null);
        fake.settleTweens();
        expect(live(fake)).toHaveLength(0);
        expect(layer.current()).toBeNull();
        expect(layer.activeTextureKey()).toBeNull();
    });

    it('re-applying the same weather does nothing (the scene polls every frame)', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('fog');
        const mounted = fake.objects.length;
        await layer.apply('fog');
        await layer.apply('fog');
        expect(fake.objects).toHaveLength(mounted);
    });

    it('a texture that lands after the sky moved on is dropped, not mounted', async () => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => (release = resolve));
        const ensureTexture = vi.fn(async (spec: SheetWeatherSpec) => {
            if (spec === WEATHER_OVERLAYS.fog) await gate;
            return { key: weatherTextureKey(spec), frames: framesFor(spec) };
        });
        const { fake, layer } = makeLayer({ ensureTexture });

        const slow = layer.apply('fog');
        await layer.apply('sunny');
        release();
        await slow;
        fake.settleTweens();

        expect(layer.current()).toBe('sunny');
        expect(live(fake).map(o => (o as FakeTileSprite).displayTexture.key)).toEqual([
            weatherTextureKey(sheetSpec('sunny')),
        ]);
    });

    it('art that is missing from the CDN leaves the floor bare, and does not throw', async () => {
        const { fake, layer } = makeLayer({ ensureTexture: async () => null });
        await expect(layer.apply('sandstorm')).resolves.toBeUndefined();
        expect(live(fake)).toHaveLength(0);
        expect(layer.activeTextureKey()).toBeNull();
    });
});

describe('drift, frames and reduced motion', () => {
    it('scrolls the tile and cycles a multi-frame strip', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('snow'); // Snow.16 — the animated one
        fake.settleTweens();
        const sprite = tiled(fake);

        const frames = framesFor(sheetSpec('snow'));
        expect(frames.length).toBeGreaterThan(1); // the strip, not a still
        layer.update(1000);
        expect(sprite.tilePositionY).not.toBe(0);
        expect(sprite.tilePositionX).not.toBe(0);
        // 1s at the spec's fps lands on frame (fps % frames) of the strip,
        // named the way the atlas names it — not a sliced sheet's index.
        expect(sprite.frame).toBe(frames[sheetSpec('snow').fps % frames.length]);
    });

    it('a single-frame sky never asks for a frame it does not have', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('fog'); // Fog.1
        fake.settleTweens();
        const sprite = tiled(fake);
        layer.update(2000);
        expect(sprite.frameSets).toHaveLength(0);
    });

    it('reduced motion keeps the overlay and freezes everything in it', async () => {
        const { fake, layer } = makeLayer({ reducedMotion: true });
        await layer.apply('snow');
        fake.settleTweens();
        const sprite = tiled(fake);

        layer.update(5000);
        expect(sprite.alpha).toBe(BALANCE.weatherOverlayAlpha.snow); // still visible
        expect(sprite.tilePositionX).toBe(0);
        expect(sprite.tilePositionY).toBe(0);
        expect(sprite.frameSets).toHaveLength(0); // never flipped a frame
    });

    it('re-fits the tile scale when the camera zooms, and only then', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('sandstorm');
        fake.settleTweens();
        const sprite = tiled(fake);
        const atZoom5 = sprite.tileScaleX;
        expect(atZoom5).toBeGreaterThan(0);

        sprite.tileScaleX = -1; // a re-fit would overwrite this
        layer.update(16);
        expect(sprite.tileScaleX).toBe(-1); // same zoom: no rebuild

        fake.setZoom(10);
        layer.update(16);
        expect(sprite.tileScaleX).toBeCloseTo(atZoom5 / 2);
    });

    it('destroy() takes the layer down and stops answering', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('cloudy');
        fake.settleTweens();

        layer.destroy();
        expect(live(fake)).toHaveLength(0);
        expect(layer.activeTextureKey()).toBeNull();
        expect(() => layer.update(16)).not.toThrow();
    });
});

/**
 * Which way each sky moves (owner report 2026-11-10: rain moved UP). A spec's
 * `velocity` is what the player sees, `+y` down. `tilePosition` is the art
 * under the sprite's corner, so the art moves the other way, in art px.
 */
describe('direction: a sky moves the way its velocity says, on screen', () => {
    /** The on-screen shift (canvas px) a tile sprite's drift amounts to. */
    function onScreen(sprite: FakeTileSprite, w: WeatherType): { x: number; y: number } {
        const scale = sheetPixelScale(sheetSpec(w));
        return { x: -sprite.tilePositionX * scale, y: -sprite.tilePositionY * scale };
    }

    it.each(SHEET_WEATHERS)(
        '%s drifts by its velocity per second, the right way round',
        async w => {
            const { fake, layer } = makeLayer();
            await layer.apply(w);
            fake.settleTweens();
            const sprite = tiled(fake);

            layer.update(1000);
            const moved = onScreen(sprite, w);
            expect(moved.x).toBeCloseTo(sheetSpec(w).velocity.x);
            expect(moved.y).toBeCloseTo(sheetSpec(w).velocity.y);
        },
    );

    it('falling skies fall: tilePosition DEcreases for a downward velocity', async () => {
        for (const w of ['hail', 'snow'] as const) {
            expect(sheetSpec(w).velocity.y, w).toBeGreaterThan(0);
            const { fake, layer } = makeLayer();
            await layer.apply(w);
            fake.settleTweens();
            layer.update(500);
            // The pre-fix layer ADDED here, and the sheet climbed.
            expect(tiled(fake).tilePositionY, w).toBeLessThan(0);
        }
    });

    it('the speed on screen does not change with the camera zoom', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('sandstorm');
        fake.settleTweens();
        const sprite = tiled(fake);

        layer.update(1000);
        const atZoom5 = onScreen(sprite, 'sandstorm').x;
        fake.setZoom(10);
        // The zoom's own re-fit moves the fill too (`zoomAnchorDrift`): measure from after it.
        layer.update(0);
        const refitted = onScreen(sprite, 'sandstorm').x;
        layer.update(1000);
        // Before 2026-11-10 the drift was divided by the TILE scale
        // (2 / zoom), so it ran `zoom` times too fast and doubled here.
        expect(onScreen(sprite, 'sandstorm').x - refitted).toBeCloseTo(atZoom5);
        expect(atZoom5).toBeCloseTo(sheetSpec('sandstorm').velocity.x);
    });

    it('screenDrift is the negated velocity in art px', () => {
        const drift = screenDrift({ x: 10, y: 40 }, 0.5);
        expect(drift.x).toBeCloseTo(-5 / WEATHER_PIXEL_SCALE);
        expect(drift.y).toBeCloseTo(-20 / WEATHER_PIXEL_SCALE);
        expect(screenDrift({ x: 12, y: 0 }, 1, 4).x).toBeCloseTo(-3);
    });

    it('a sheet with its own pixel scale tiles at it, at every zoom', async () => {
        // Hail's 24px cell at the shared scale was a fine wallpaper of streaks.
        expect(sheetPixelScale(sheetSpec('hail'))).toBeGreaterThan(WEATHER_PIXEL_SCALE);
        const { fake, layer } = makeLayer();
        await layer.apply('hail');
        expect(tiled(fake).tileScaleX).toBeCloseTo(sheetPixelScale(sheetSpec('hail')) / 5);
    });

    it('hail is driven along its own streaks: down and to the left', () => {
        // Blizzard.1's streaks lean `/`, ~30° off the horizontal. A sheet
        // driven across its own slant reads as dashes sliding sideways.
        const { x, y } = sheetSpec('hail').velocity;
        expect(x).toBeLessThan(0);
        expect(y).toBeGreaterThan(0);
        const degrees = (Math.atan2(y, -x) * 180) / Math.PI;
        expect(degrees).toBeGreaterThan(20);
        expect(degrees).toBeLessThan(45);
    });

    it('snow only adds a breath of wind to a strip that falls by itself', () => {
        // The strip moves its flakes down 2 art px a frame. Anything near
        // that, the other way, freezes them in the air.
        const { x, y } = sheetSpec('snow').velocity;
        expect(y).toBeGreaterThanOrEqual(0);
        expect(Math.hypot(x, y)).toBeLessThan(
            2 * sheetPixelScale(sheetSpec('snow')) * sheetSpec('snow').fps,
        );
    });
});

/**
 * The weather belongs to the floor, not the camera (owner playtest
 * 2026-11-29: "the rain moves with the camera"). The layer is pinned to the
 * camera to cover the view, and what it shows keeps to the floor as the
 * camera follows the leader: every sky, rain included, under reduced motion
 * too (that motion is the camera's, not the weather's).
 */
describe('every sky keeps to the floor while the camera moves', () => {
    it('scrollDrift is the scroll times the zoom, in art px', () => {
        expect(scrollDrift({ x: 10, y: -4 }, 5)).toEqual({ x: 25, y: -10 });
        expect(scrollDrift({ x: 10, y: 0 }, 5, 4)).toEqual({ x: 12.5, y: 0 });
    });

    it.each(SHEET_WEATHERS)('%s: the fill moves with the floor, on top of its own drift', async weather => {
        const { fake, layer } = makeLayer();
        await layer.apply(weather);
        const sprite = tiled(fake);
        layer.update(0);
        const x0 = sprite.tilePositionX;
        const y0 = sprite.tilePositionY;
        fake.scrollBy(6, -2);
        layer.update(0);
        const scale = sheetPixelScale(sheetSpec(weather));
        expect(sprite.tilePositionX - x0).toBeCloseTo((6 * 5) / scale, 9);
        expect(sprite.tilePositionY - y0).toBeCloseTo((-2 * 5) / scale, 9);
        // A frame with no camera move adds only the sky's own drift.
        const x1 = sprite.tilePositionX;
        layer.update(100);
        expect(sprite.tilePositionX - x1).toBeCloseTo(screenDrift(sheetSpec(weather).velocity, 0.1, scale).x, 9);
    });

    it('under reduced motion the sky stops drifting but still keeps to the floor', async () => {
        const { fake, layer } = makeLayer({ reducedMotion: true });
        await layer.apply('fog');
        const sprite = tiled(fake);
        layer.update(500);
        expect(sprite.tilePositionX).toBe(0);
        fake.scrollBy(4, 0);
        layer.update(16);
        expect(sprite.tilePositionX).toBeCloseTo((4 * 5) / WEATHER_PIXEL_SCALE, 9);
    });

    it('rain: every drop keeps its point on the floor as the camera follows the leader', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('rain');
        layer.update(0);
        const rain = layer.activeRain()!;
        const before = rain.drops.map(d => ({ x: d.x, y: d.y, parallax: d.parallax }));
        fake.scrollBy(3, 1);
        layer.update(0);
        const { x, y, w, h } = rain.bounds();
        rain.drops.forEach((drop, i) => {
            const k = before[i].parallax;
            expect(drop.x).toBeCloseTo(wrapInto(before[i].x - 3 * 5 * k, x, w), 6);
            expect(drop.y).toBeCloseTo(wrapInto(before[i].y - 1 * 5 * k, y, h), 6);
        });
        // The field moved; the graphics it is drawn on stayed pinned to the camera.
        expect(fake.graphics[0].scrollFactor).toBe(0);
    });

    it('rain is mounted already falling, rings and all, so the floor never shows an empty first second', async () => {
        const { layer } = makeLayer();
        await layer.apply('rain');
        const rain = layer.activeRain()!;
        expect(rain.splashes.length).toBeGreaterThan(0);
        expect(Math.max(...rain.drops.map(d => d.age / d.life))).toBeGreaterThan(0.75);
    });
});

/** Rain (2026-11-10): single drawn drops, falling. */
/**
 * A zoom keeps the sky over the floor (owner playtest 2026-11-29: "the
 * clouds in dungeons also move with the camera"). The zoom's fixed point is
 * the screen's center, so the world point under it never moves while the
 * camera zooms, and neither may the art drawn there. Before, the re-fit set
 * only the tile scale, and the pattern (laid from the sprite's corner) slid
 * by half the sprite's size times the zoom change: at 800 px wide, one
 * wheel step from 5 to 6 moved the clouds 400 art px.
 */
describe('a zoom keeps the sky over the floor', () => {
    /** The art px drawn at the screen's center: the corner's art plus half the sprite in art px. */
    function artAtCenter(sprite: FakeTileSprite): { x: number; y: number } {
        return {
            x: sprite.tilePositionX + sprite.width / 2 / sprite.tileScaleX,
            y: sprite.tilePositionY + sprite.height / 2 / sprite.tileScaleX,
        };
    }

    it.each(SHEET_WEATHERS)('%s: a wheel step and a scene\'s zoom ease leave the art under the center where it was', async w => {
        // Reduced motion, so the only thing moving the fill is the camera.
        const { fake, layer } = makeLayer({ reducedMotion: true });
        await layer.apply(w);
        fake.settleTweens();
        const sprite = tiled(fake);
        const before = artAtCenter(sprite);

        fake.setZoom(6);
        layer.update(16);
        expect(artAtCenter(sprite).x).toBeCloseTo(before.x, 6);
        expect(artAtCenter(sprite).y).toBeCloseTo(before.y, 6);

        // An ease, frame by frame, out past the base and back in.
        for (const zoom of [5.8, 5.2, 4.4, 3.1, 2.5, 3.7, 5, 7.25, 10]) {
            fake.setZoom(zoom);
            layer.update(16);
            expect(artAtCenter(sprite).x, `${w} at zoom ${zoom}`).toBeCloseTo(before.x, 6);
            expect(artAtCenter(sprite).y, `${w} at zoom ${zoom}`).toBeCloseTo(before.y, 6);
        }
    });

    it('the art still keeps its size on screen through the zoom', async () => {
        const { fake, layer } = makeLayer({ reducedMotion: true });
        await layer.apply('cloudy');
        fake.settleTweens();
        const sprite = tiled(fake);
        fake.setZoom(8);
        layer.update(16);
        // Art px × tile scale × zoom = canvas px per art px.
        expect(sprite.tileScaleX * 8).toBeCloseTo(sheetPixelScale(sheetSpec('cloudy')));
    });

    it('zoomAnchorDrift cancels the new zoom at the center, in art px', () => {
        const size = { width: 1600, height: 900 };
        expect(zoomAnchorDrift(size, 5, 5)).toEqual({ x: 0, y: 0 });
        const drift = zoomAnchorDrift(size, 5, 6);
        expect(drift.x).toBeCloseTo((-800 * 1) / WEATHER_PIXEL_SCALE);
        expect(drift.y).toBeCloseTo((-450 * 1) / WEATHER_PIXEL_SCALE);
        expect(zoomAnchorDrift(size, 6, 5, 4).x).toBeCloseTo(200);
    });
});

describe('rain', () => {
    const RAIN = WEATHER_OVERLAYS.rain;
    if (RAIN.source !== 'procedural') throw new Error('rain is drawn');
    const PROFILE = RAIN.rain;

    function field(reducedMotion = false, width = 1280, height = 720): RainField {
        const rain = new RainField({
            profile: PROFILE,
            velocity: RAIN.velocity,
            pixelScale: WEATHER_PIXEL_SCALE,
            random: mulberry32(5),
            reducedMotion,
        });
        rain.resize(width, height);
        return rain;
    }

    it('every drop falls DOWN, and only slightly to the side', () => {
        const rain = field();
        expect(rain.drops.length).toBeGreaterThan(20);
        const before = rain.drops.map(d => ({ ...d }));
        rain.step(16);
        let moved = 0;
        rain.drops.forEach((drop, i) => {
            // A drop that landed this frame was replaced by a new one.
            if (drop.age < before[i].age) return;
            moved++;
            const dy = drop.y - before[i].y;
            const dx = drop.x - before[i].x;
            expect(dy).toBeGreaterThan(0);
            expect(Math.abs(dx)).toBeLessThan(dy * 0.3);
        });
        expect(moved).toBeGreaterThan(rain.drops.length / 2);
    });

    it('a streak trails UP from its head along its own fall', () => {
        const rain = field();
        for (const drop of rain.drops) {
            const tail = rain.tail(drop);
            expect(tail.y).toBeLessThan(drop.y);
            expect(Math.hypot(drop.x - tail.x, drop.y - tail.y)).toBeCloseTo(drop.length);
        }
    });

    it('near drops are longer and faster than far ones (the parallax)', () => {
        const rain = field();
        const bySpeed = [...rain.drops].sort((a, b) => a.vy - b.vy);
        const slow = bySpeed.slice(0, 5);
        const fast = bySpeed.slice(-5);
        const mean = (ds: typeof slow, f: (d: (typeof slow)[0]) => number) =>
            ds.reduce((sum, d) => sum + f(d), 0) / ds.length;
        expect(mean(fast, d => d.length)).toBeGreaterThan(mean(slow, d => d.length));
        expect(mean(fast, d => d.alpha)).toBeGreaterThan(mean(slow, d => d.alpha));
    });

    it('leaves a FEW flat rings where drops land, which then fade', () => {
        const rain = field();
        let landings = 0;
        let maxRings = 0;
        for (let i = 0; i < 300; i++) {
            const ages = rain.drops.map(d => d.age);
            rain.step(16);
            landings += rain.drops.filter((d, j) => d.age < ages[j]).length;
            maxRings = Math.max(maxRings, rain.splashes.length);
        }
        expect(landings).toBeGreaterThan(100);
        expect(maxRings).toBeGreaterThan(0);
        // A few: well under one ring per drop on screen.
        expect(maxRings).toBeLessThan(rain.drops.length / 2);
        const ring = { x: 0, y: 0, ageMs: PROFILE.splashMs * 0.99 };
        expect(rain.splashShape(ring).alpha).toBeLessThan(0.05);
    });

    it('scales to the screen and never past its cap (the phone and 4K bound)', () => {
        const phone = RainField.dropCount(PROFILE, 390, 844);
        const desktop = RainField.dropCount(PROFILE, 1920, 1080);
        const huge = RainField.dropCount(PROFILE, 3840 * 2, 2160 * 2);
        expect(phone).toBeGreaterThan(0);
        expect(phone).toBeLessThan(desktop);
        expect(desktop).toBeLessThanOrEqual(PROFILE.maxDrops);
        expect(huge).toBe(PROFILE.maxDrops);
    });

    it('a stalled frame does not teleport the rain', () => {
        const rain = field();
        const before = rain.drops.map(d => ({ ...d }));
        rain.step(10_000);
        rain.drops.forEach((drop, i) => {
            if (drop.age < before[i].age) return;
            expect(drop.y - before[i].y).toBeLessThanOrEqual(drop.vy * 0.1 + 1e-6);
        });
    });

    describe('reduced motion: the same rain, calmer', () => {
        it('fewer drops, falling slower, and no splashes at all', () => {
            const calm = field(true);
            const full = field(false);
            expect(calm.drops.length).toBeLessThan(full.drops.length * 0.6);
            const meanVy = (r: RainField) => r.drops.reduce((s, d) => s + d.vy, 0) / r.drops.length;
            expect(meanVy(calm)).toBeLessThan(meanVy(full) * 0.5);
            for (let i = 0; i < 400; i++) calm.step(16);
            expect(calm.splashes).toHaveLength(0);
        });

        it('still falls down, rather than freezing into scratches on the floor', () => {
            const calm = field(true);
            const before = calm.drops.map(d => ({ ...d }));
            calm.step(16);
            const fell = calm.drops.filter(
                (d, i) => d.age >= before[i].age && d.y > before[i].y,
            ).length;
            expect(fell).toBeGreaterThan(calm.drops.length / 2);
        });

        it('the layer passes reduced motion on to its rain', async () => {
            const { fake, layer } = makeLayer({ reducedMotion: true });
            await layer.apply('rain');
            fake.settleTweens();
            expect(layer.activeRain()?.reducedMotion).toBe(true);
            layer.update(16);
            expect(fake.graphics[0].lines.length).toBeGreaterThan(0);
            expect(fake.graphics[0].alpha).toBe(BALANCE.weatherOverlayAlpha.rain);
        });
    });

    describe('the layer draws it', () => {
        it('one streak per visible drop, head below tail, in canvas px about the camera center', async () => {
            const { fake, layer } = makeLayer();
            await layer.apply('rain');
            fake.settleTweens();
            layer.update(16);
            const g = fake.graphics[0];
            const rain = layer.activeRain()!;
            expect(g.lines.length).toBeGreaterThan(0);
            expect(g.lines.length).toBeLessThanOrEqual(rain.drops.length);
            for (const line of g.lines) expect(line.y2).toBeGreaterThan(line.y1);
            // Pinned to the zoom's fixed point at 1 / zoom: same size on screen at any zoom.
            expect(g.x).toBe(400);
            expect(g.y).toBe(225);
            expect(g.scale).toBeCloseTo(1 / 5);
            fake.setZoom(10);
            layer.update(16);
            expect(g.scale).toBeCloseTo(1 / 10);
        });

        it('rain fading out keeps falling until it is gone', async () => {
            const { fake, layer } = makeLayer();
            await layer.apply('rain');
            fake.settleTweens();
            layer.update(16);
            const g = fake.graphics[0];

            await layer.apply(null);
            const frozen = JSON.stringify(g.lines);
            layer.update(16);
            expect(JSON.stringify(g.lines)).not.toBe(frozen);

            fake.settleTweens();
            expect(g.destroyed).toBe(true);
            expect(() => layer.update(16)).not.toThrow();
        });

        it('destroy() takes fading rain down too', async () => {
            const { fake, layer } = makeLayer();
            await layer.apply('rain');
            await layer.apply('sunny');
            layer.destroy();
            expect(fake.graphics[0].destroyed).toBe(true);
        });
    });
});

/**
 * `ensureWeatherTexture` — the loading half (ticket A7).
 *
 * A3 shipped this as a second loading path: fetch `bg/<Name>.<K>.png` by
 * filename, measure the image, `addSpriteSheet` it into K slices. `bg/` has
 * a manifest now, so the path is the one every other category uses, and what
 * is worth asserting changed with it — not "the slicer cut 16 frames" but
 * "the loader was asked for the key the manifest lists, and the frames that
 * came back are the atlas's own".
 */
describe('ensureWeatherTexture', () => {
    function setup() {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: AssetService,
                    useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
                },
            ],
        });
        const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
        const sheets = TestBed.inject(SheetLoaderService);
        fake.seedJson('sheet_bg_manifest', BG_MANIFEST);
        sheets.initFromCache(fake.scene, ['bg']);
        return { fake, sheets };
    }

    it('loads a bg sky through the sheet loader, atlas frames and all', async () => {
        const { fake, sheets } = setup();

        const refs = await ensureWeatherTexture(fake.scene, sheetSpec('snow'), { sheets });

        expect(refs?.key).toBe('sheet:bg:Snow.16');
        expect(refs?.frames).toHaveLength(16);
        expect(refs?.frames[0]).toBe('Snow.16_000_000.png');
        // The atlas + its JSON, from the bg prefix. One load, no second path.
        expect(fake.loads).toEqual([
            {
                kind: 'atlas',
                key: 'sheet:bg:Snow.16',
                urls: ['https://cdn.test/bg/Snow.16.png', 'https://cdn.test/bg/Snow.16.json'],
            },
        ]);
    });

    it('a still backdrop is one frame, and is not re-fetched', async () => {
        const { fake, sheets } = setup();
        const deps = { sheets };

        const first = await ensureWeatherTexture(fake.scene, sheetSpec('fog'), deps);
        expect(first).toEqual({ key: 'sheet:bg:Fog.1', frames: ['Fog.1_000_000.png'] });

        const second = await ensureWeatherTexture(fake.scene, sheetSpec('fog'), deps);
        expect(second).toEqual(first);
        expect(fake.loads).toHaveLength(1);
    });

    it('leaves the floor bare when the art 404s', async () => {
        const { fake, sheets } = setup();
        fake.failLoads('sheet:bg:Fog.1');

        await expect(
            ensureWeatherTexture(fake.scene, sheetSpec('fog'), { sheets }),
        ).resolves.toBeNull();
    });
});
