import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// The loader half reaches `SheetLoaderService`, which imports Phaser for its
// event names — and real Phaser cannot be imported under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { BALANCE } from '../../../config/balance.config';
import { AssetService } from '../../../../core/services/asset.service';
import {
    WEATHER_OVERLAYS,
    weatherTextureKey,
    type WeatherOverlaySpec,
} from '../../../config/weather-overlays.config';
import { sheetFrameName } from '../sheets/sheet-manifest';
import { SheetLoaderService } from '../sheets/sheet-loader.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import BG_MANIFEST from '../../../../../testing/fixtures/bg-manifest.json';
import type { WeatherType } from '../turn-system/dungeon-turn.store';
import {
    ensureWeatherTexture,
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
function framesFor(spec: WeatherOverlaySpec): string[] {
    const count =
        spec.source === 'bg'
            ? (BG_MANIFEST.sheets.find(sheet => sheet.key === spec.key)?.frames_per_row ?? 0)
            : (spec.frames ?? 1);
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
            frames: framesFor(spec),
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

    it('names a manifest key for each sky, in the sheet loader namespace', () => {
        // Every bg sky is a key `bg/manifest.json` really lists (A7) — the
        // check the old filename table could not make.
        const bgKeys = BG_MANIFEST.sheets.map(sheet => sheet.key);
        for (const spec of Object.values(WEATHER_OVERLAYS)) {
            if (spec.source !== 'bg') continue;
            expect(bgKeys, spec.key).toContain(spec.key);
            expect(weatherTextureKey(spec)).toBe(`sheet:bg:${spec.key}`);
            // The count is the manifest's to state, never the config's.
            expect(spec.frames).toBeUndefined();
        }
        // Rain has no bg art at all — doc 17's own fallback is the particle
        // sheet, whose loader uses bare keys and needs its frame count told.
        expect(WEATHER_OVERLAYS.rain.source).toBe('particle');
        expect(weatherTextureKey(WEATHER_OVERLAYS.rain)).toBe('Rain.None');
        expect(WEATHER_OVERLAYS.rain.frames).toBe(5);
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
            return { key: weatherTextureKey(spec), frames: framesFor(spec) };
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

        const frames = framesFor(WEATHER_OVERLAYS.snow);
        expect(frames.length).toBeGreaterThan(1); // the strip, not a still
        layer.update(1000);
        expect(sprite.tilePositionY).not.toBe(0);
        expect(sprite.tilePositionX).not.toBe(0);
        // 1s at the spec's fps lands on frame (fps % frames) of the strip,
        // named the way the atlas names it — not a sliced sheet's index.
        expect(sprite.frame).toBe(frames[WEATHER_OVERLAYS.snow.fps % frames.length]);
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
        const ensureParticle = vi.fn(async () => true);
        return { fake, sheets, ensureParticle };
    }

    it('loads a bg sky through the sheet loader, atlas frames and all', async () => {
        const { fake, sheets, ensureParticle } = setup();

        const refs = await ensureWeatherTexture(fake.scene, WEATHER_OVERLAYS.snow, {
            sheets,
            ensureParticle,
        });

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
        expect(ensureParticle).not.toHaveBeenCalled();
    });

    it('a still backdrop is one frame, and is not re-fetched', async () => {
        const { fake, sheets, ensureParticle } = setup();
        const deps = { sheets, ensureParticle };

        const first = await ensureWeatherTexture(fake.scene, WEATHER_OVERLAYS.fog, deps);
        expect(first).toEqual({ key: 'sheet:bg:Fog.1', frames: ['Fog.1_000_000.png'] });

        const second = await ensureWeatherTexture(fake.scene, WEATHER_OVERLAYS.fog, deps);
        expect(second).toEqual(first);
        expect(fake.loads).toHaveLength(1);
    });

    it('rain still comes from the particle sheet — the dump has no rain backdrop', async () => {
        const { fake, sheets, ensureParticle } = setup();

        const refs = await ensureWeatherTexture(fake.scene, WEATHER_OVERLAYS.rain, {
            sheets,
            ensureParticle,
        });

        expect(ensureParticle).toHaveBeenCalledWith('Rain.None');
        // Bare key: the particle loader has never namespaced its textures.
        expect(refs?.key).toBe('Rain.None');
        expect(refs?.frames).toEqual([
            'Rain.None_000_000.png',
            'Rain.None_000_001.png',
            'Rain.None_000_002.png',
            'Rain.None_000_003.png',
            'Rain.None_000_004.png',
        ]);
        expect(fake.loads).toEqual([]); // the particle loader does its own
    });

    it('leaves the floor bare when the art 404s, either side', async () => {
        const { fake, sheets, ensureParticle } = setup();
        fake.failLoads('sheet:bg:Fog.1');

        await expect(
            ensureWeatherTexture(fake.scene, WEATHER_OVERLAYS.fog, { sheets, ensureParticle }),
        ).resolves.toBeNull();

        await expect(
            ensureWeatherTexture(fake.scene, WEATHER_OVERLAYS.rain, {
                sheets,
                ensureParticle: async () => false,
            }),
        ).resolves.toBeNull();
    });
});
