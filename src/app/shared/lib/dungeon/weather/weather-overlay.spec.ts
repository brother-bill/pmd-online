import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../config/balance.config';
import {
    WEATHER_OVERLAYS,
    weatherOverlayFile,
    weatherTextureKey,
    type WeatherOverlaySpec,
} from '../../../config/weather-overlays.config';
import type { WeatherType } from '../turn-system/dungeon-turn.store';
import {
    WeatherOverlayLayer,
    WEATHER_OVERLAY_DEPTH,
    type WeatherOverlayDeps,
} from './weather-overlay';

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
 * and tweens that must be inspectable mid-flight.
 */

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
    tweens: PendingTween[];
    /** Run every queued tween to its end value. */
    settleTweens(): void;
    setZoom(zoom: number): void;
}

function fakeScene(): FakeScene {
    const objects: FakeTileSprite[] = [];
    const tweens: PendingTween[] = [];
    const camera = { width: 800, height: 450, zoom: 5 };

    let uuid = 0;
    const makeObject = (
        key: string,
        frame: string | number | undefined,
        tiled: boolean,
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
                _w: number,
                _h: number,
                key: string,
                frame?: string | number,
            ) => makeObject(key, frame, true),
            image: (_x: number, _y: number, key: string) => makeObject(key, undefined, false),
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
        (async (spec: WeatherOverlaySpec) => ({
            key: weatherTextureKey(spec),
            frames:
                spec.frames > 1 ? Array.from({ length: spec.frames }, (_, i) => i) : [],
        }));
    const layer = new WeatherOverlayLayer({
        scene: fake.scene,
        ensureTexture,
        reducedMotion: options.reducedMotion,
    });
    return { fake, layer };
}

/** The live (non-destroyed) overlay objects. */
function live(fake: FakeScene): FakeTileSprite[] {
    return fake.objects.filter(o => !o.destroyed);
}

const ALL_WEATHERS = Object.keys(WEATHER_OVERLAYS) as WeatherType[];

describe('every weather has a layer', () => {
    it.each(ALL_WEATHERS)('%s mounts its own art, camera-fixed and above the floor', async w => {
        const { fake, layer } = makeLayer();
        await layer.apply(w);
        fake.settleTweens();

        const sprite = live(fake)[0];
        expect(sprite).toBeDefined();
        expect(sprite.displayTexture.key).toBe(weatherTextureKey(WEATHER_OVERLAYS[w]));
        expect(layer.activeTextureKey()).toBe(sprite.displayTexture.key);
        // Named, because a probe cannot find a tile sprite by texture key.
        expect(sprite.name).toBe(`weather:${weatherTextureKey(WEATHER_OVERLAYS[w])}`);
        expect(sprite.scrollFactor).toBe(0);
        expect(sprite.depth).toBe(WEATHER_OVERLAY_DEPTH);
        expect(sprite.blend).toBe(WEATHER_OVERLAYS[w].blend);
        expect(sprite.alpha).toBe(BALANCE.weatherOverlayAlpha[w]);
    });

    it('names a real CDN path for each sky, frame count included', () => {
        expect(weatherOverlayFile(WEATHER_OVERLAYS.fog)).toBe('bg/Fog.1.png');
        expect(weatherOverlayFile(WEATHER_OVERLAYS.snow)).toBe('bg/Snow.16.png');
        expect(WEATHER_OVERLAYS.snow.frames).toBe(16);
        // Rain has no bg art at all — doc 17's own fallback is the particle sheet.
        expect(WEATHER_OVERLAYS.rain.source).toBe('particle');
        expect(weatherOverlayFile(WEATHER_OVERLAYS.rain)).toBe('particle/Rain.None.png');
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
        const rain = live(fake)[0];

        await layer.apply('sunny');
        // Both are on screen at once — that IS the crossfade.
        expect(live(fake)).toHaveLength(2);
        expect(fake.tweens.some(t => t.targets === rain && t.alpha === 0)).toBe(true);
        expect(fake.tweens.every(t => t.duration === BALANCE.weatherCrossfadeMs)).toBe(true);

        fake.settleTweens();
        expect(rain.destroyed).toBe(true);
        expect(live(fake)).toHaveLength(1);
        expect(layer.activeTextureKey()).toBe(weatherTextureKey(WEATHER_OVERLAYS.sunny));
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
        const ensureTexture = vi.fn(async (spec: WeatherOverlaySpec) => {
            if (spec === WEATHER_OVERLAYS.fog) await gate;
            return { key: weatherTextureKey(spec), frames: [] };
        });
        const { fake, layer } = makeLayer({ ensureTexture });

        const slow = layer.apply('fog');
        await layer.apply('sunny');
        release();
        await slow;
        fake.settleTweens();

        expect(layer.current()).toBe('sunny');
        expect(live(fake).map(o => o.displayTexture.key)).toEqual([
            weatherTextureKey(WEATHER_OVERLAYS.sunny),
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
        const sprite = live(fake)[0];

        layer.update(1000);
        expect(sprite.tilePositionY).not.toBe(0);
        expect(sprite.tilePositionX).not.toBe(0);
        // 1s at the spec's fps lands on frame (fps % 16) of the strip.
        expect(sprite.frame).toBe(WEATHER_OVERLAYS.snow.fps % WEATHER_OVERLAYS.snow.frames);
    });

    it('a single-frame sky never asks for a frame it does not have', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('fog'); // Fog.1
        fake.settleTweens();
        const sprite = live(fake)[0];
        layer.update(2000);
        expect(sprite.frameSets).toHaveLength(0);
    });

    it('reduced motion keeps the overlay and freezes everything in it', async () => {
        const { fake, layer } = makeLayer({ reducedMotion: true });
        await layer.apply('snow');
        fake.settleTweens();
        const sprite = live(fake)[0];

        layer.update(5000);
        expect(sprite.alpha).toBe(BALANCE.weatherOverlayAlpha.snow); // still visible
        expect(sprite.tilePositionX).toBe(0);
        expect(sprite.tilePositionY).toBe(0);
        expect(sprite.frameSets).toHaveLength(0); // never flipped a frame
    });

    it('re-fits the tile scale when the camera zooms, and only then', async () => {
        const { fake, layer } = makeLayer();
        await layer.apply('rain');
        fake.settleTweens();
        const sprite = live(fake)[0];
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
