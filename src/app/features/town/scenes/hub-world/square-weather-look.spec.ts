import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';

import { HubWorldScene } from './hub-world.scene';
import {
    SQUARE_CLOUD_ART_BRIEF,
    SQUARE_RAIN_DEPTH,
    cloudPuffs,
    cloudScreenPoint,
    cloudSeat,
    mountSquareWeather,
    rainPixelScale,
    wrapInto,
} from './square-weather-look';
import { canvasToWorld, worldToCanvas } from '../../../../shared/lib/weather/rain-field';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SQUARE_WEATHER_LOOK } from '../../config/square-weather.config';
import { STORY_LIGHT_TINTS } from '../../../story/scenes/story-staging';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import type { SquareWeather } from '../../../story/lib/square-weather';

/**
 * Movement 3's two weathers over the square (owner R16 point 37: "It's
 * talking about rain in these scenes and I don't see any"): what each day
 * draws, that the rain reads at every zoom, that reduced motion gets still
 * sheets, and that the square and the Two weathers scene always mount the
 * weather the lines describe.
 */

interface Recorded {
    kind: 'rectangle' | 'graphics' | 'image';
    color?: number;
    key?: string;
    tint?: number;
    alpha: number;
    depth: number;
    x: number;
    y: number;
    scale: number;
    name?: string;
    destroyed: boolean;
    lines: number;
    rings: number;
}

/** Just enough Phaser for the look: chainable game objects that remember what they were set to. */
function fakeScene(opts: { width?: number; height?: number; zoom?: number; canvas?: boolean } = {}) {
    const objects: Recorded[] = [];
    const textures = new Set<string>();
    const camera = { width: opts.width ?? 1920, height: opts.height ?? 1080, zoom: opts.zoom ?? 3, scrollX: 0, scrollY: 0 };
    const make = (kind: Recorded['kind'], extra: Partial<Recorded> = {}) => {
        const rec: Recorded = { kind, alpha: 1, depth: 0, x: 0, y: 0, scale: 1, destroyed: false, lines: 0, rings: 0, ...extra };
        objects.push(rec);
        const obj: Record<string, unknown> = {
            setScrollFactor: () => obj,
            setDepth: (depth: number) => ((rec.depth = depth), obj),
            setAlpha: (alpha: number) => ((rec.alpha = alpha), obj),
            setTint: (tint: number) => ((rec.tint = tint), obj),
            setName: (name: string) => ((rec.name = name), obj),
            setPosition: (x: number, y: number) => ((rec.x = x), (rec.y = y), obj),
            setScale: (scale: number) => ((rec.scale = scale), obj),
            clear: () => ((rec.lines = 0), (rec.rings = 0), obj),
            lineStyle: () => obj,
            lineBetween: () => (rec.lines++, obj),
            strokeEllipse: () => (rec.rings++, obj),
            destroy: () => void (rec.destroyed = true),
        };
        // Read back as Phaser's own `alpha` (a late weather fades each part up to it).
        Object.defineProperty(obj, 'alpha', { get: () => rec.alpha });
        return obj;
    };
    const scene = {
        cameras: { main: camera },
        add: {
            rectangle: (_x: number, _y: number, _w: number, _h: number, color: number) => make('rectangle', { color }),
            graphics: () => make('graphics'),
            image: (_x: number, _y: number, key: string) => make('image', { key }),
        },
        textures: opts.canvas === false
            ? undefined
            : {
                exists: (key: string) => textures.has(key),
                addCanvas: (key: string) => (textures.add(key), { setFilter: vi.fn() }),
            },
        tweens: { killTweensOf: vi.fn(), add: vi.fn() },
    } as unknown as Phaser.Scene;
    return { scene, objects, camera, textures };
}

/** jsdom paints nothing; a 2D context that takes the calls is enough to bake a cloud. */
function stubCanvas(): void {
    const gradient = { addColorStop: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        createRadialGradient: () => gradient,
        fillRect: vi.fn(),
        fillStyle: '',
    } as unknown as CanvasRenderingContext2D);
}

/** A replayable [0, 1) stream, so a spec's drops land in the same places every run. */
function stream(seed = 7): () => number {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return (state - 1) / 2147483646;
    };
}

afterEach(() => vi.restoreAllMocks());

describe('square weather look — rain', () => {
    it('draws a cool overcast tint and a heavy field of streaks over the view', () => {
        const { scene, objects } = fakeScene();
        const look = mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() });

        const tints = objects.filter(o => o.kind === 'rectangle');
        expect(tints.map(t => [t.color, t.alpha])).toEqual(SQUARE_WEATHER_LOOK.rain.tints.map(t => [t.color, t.alpha]));
        const rain = objects.find(o => o.name === 'square-weather:rain')!;
        expect(rain.depth).toBe(SQUARE_RAIN_DEPTH);
        expect(rain.depth).toBeGreaterThan(Math.max(...tints.map(t => t.depth)));
        // A 1920x1080 canvas: about twice the dungeon's 140 at most, under the profile's cap.
        expect(look.rain!.drops.length).toBeGreaterThan(250);
        expect(look.rain!.drops.length).toBeLessThanOrEqual(SQUARE_WEATHER_LOOK.rain.profile.maxDrops);
        expect(rain.lines).toBeGreaterThan(200);
        expect(look.clouds).toBe(0);
    });

    it('falls, and leaves rings where some of it lands', () => {
        const { scene, objects } = fakeScene();
        const look = mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() });
        const before = look.rain!.drops.map(d => d.y);
        for (let frame = 0; frame < 60; frame++) look.update(16);
        expect(look.rain!.drops.map(d => d.y)).not.toEqual(before);
        expect(look.rain!.splashes.length).toBeGreaterThan(0);
        expect(objects.find(o => o.name === 'square-weather:rain')!.rings).toBeGreaterThan(0);
    });

    it('is drawn in canvas px at 1 / zoom, so a streak is one size on screen at every zoom', () => {
        for (const zoom of [1, 3, 6]) {
            const { scene, objects } = fakeScene({ zoom });
            const look = mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() });
            look.update(16);
            const rain = objects.find(o => o.name === 'square-weather:rain')!;
            expect(rain.scale).toBeCloseTo(1 / zoom);
            // Pinned to the camera's center, the zoom's fixed point.
            expect([rain.x, rain.y]).toEqual([960, 540]);
        }
    });

    it('thickens with the canvas, never thinner than the dungeon rain', () => {
        expect(rainPixelScale(360)).toBe(2);
        expect(rainPixelScale(1080)).toBe(3);
        expect(rainPixelScale(2160)).toBe(6);
        const [shortest, longest] = SQUARE_WEATHER_LOOK.rain.profile.length;
        for (const [width, height] of [[1920, 1080], [3840, 2160]]) {
            const { scene } = fakeScene({ width, height });
            const scale = rainPixelScale(height);
            const lengths = mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() }).rain!.drops.map(d => d.length);
            expect(Math.min(...lengths)).toBeGreaterThanOrEqual(shortest * scale - 1e-9);
            expect(Math.max(...lengths)).toBeLessThanOrEqual(longest * scale + 1e-9);
        }
    });

    it('is a still sheet under reduced motion: drawn once where it is, no rings', () => {
        const { scene, objects, camera } = fakeScene();
        const look = mountSquareWeather(scene, 'rain', { reducedMotion: true, random: stream() });
        const sheet = look.rain!.drops.map(d => [d.x, d.y]);
        expect(sheet.length).toBeGreaterThan(0);
        for (let frame = 0; frame < 60; frame++) look.update(16);
        expect(look.rain!.drops.map(d => [d.x, d.y])).toEqual(sheet);
        expect(look.rain!.splashes).toEqual([]);
        // A zoom change redraws the sheet at the new zoom, each streak on the same cobble.
        const field = look.rain!;
        const before = { width: 1920, height: 1080, zoom: 3, scrollX: 0, scrollY: 0 };
        const grounds = field.drops.map(d => canvasToWorld(before, d, d.parallax));
        camera.zoom = 5;
        look.update(16);
        expect(objects.find(o => o.name === 'square-weather:rain')!.scale).toBeCloseTo(1 / 5);
        const after = { ...before, zoom: 5 };
        const { x, y, w, h } = field.bounds();
        field.drops.forEach((drop, i) => {
            const at = worldToCanvas(after, grounds[i], drop.parallax);
            expect(drop.x).toBeCloseTo(wrapInto(at.x, x, w), 6);
            expect(drop.y).toBeCloseTo(wrapInto(at.y, y, h), 6);
        });
        // …and a camera that moves keeps the still sheet on the ground too.
        const scrolled = field.drops.map(d => ({ x: d.x, y: d.y, parallax: d.parallax }));
        camera.scrollX = 4;
        look.update(16);
        field.drops.forEach((drop, i) => {
            expect(drop.x).toBeCloseTo(wrapInto(scrolled[i].x - 4 * 5 * scrolled[i].parallax, x, w), 6);
        });
        expect(look.rain!.splashes).toEqual([]);
    });

    it('keeps to the cobbles while the camera follows the leader (owner playtest 2026-11-29)', () => {
        const { scene, camera } = fakeScene();
        const look = mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() });
        const field = look.rain!;
        const ground = field.drops.filter(d => d.parallax === 1).map(d => ({ drop: d, x: d.x, y: d.y }));
        expect(ground.length).toBeGreaterThan(field.drops.length / 2);
        // The camera follows the leader 6 world px right and 2 down in a frame that takes no time.
        camera.scrollX = 6;
        camera.scrollY = 2;
        look.update(0);
        const { x, y, w, h } = field.bounds();
        for (const { drop, x: x0, y: y0 } of ground) {
            expect(drop.x).toBeCloseTo(wrapInto(x0 - 6 * 3, x, w), 6);
            expect(drop.y).toBeCloseTo(wrapInto(y0 - 2 * 3, y, h), 6);
        }
    });

    it('is falling, rings and all, the moment it is mounted, so the square can fade in on it', () => {
        const { scene } = fakeScene();
        const look = mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() });
        expect(look.rain!.splashes.length).toBeGreaterThan(0);
        const ages = look.rain!.drops.map(d => d.age / d.life);
        expect(Math.min(...ages)).toBeLessThan(0.25);
        expect(Math.max(...ages)).toBeGreaterThan(0.75);
    });

    it('fades in over the square when asked, and is up at once otherwise', () => {
        const { scene, objects } = fakeScene();
        const tweens = (scene as unknown as { tweens: { add: ReturnType<typeof vi.fn> } }).tweens;
        mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() });
        expect(tweens.add).not.toHaveBeenCalled();
        expect(objects.find(o => o.name === 'square-weather:rain')!.alpha).toBe(SQUARE_WEATHER_LOOK.rain.alpha);
        objects.length = 0;
        mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream(), fadeInMs: 800 });
        expect(objects.every(o => o.alpha === 0)).toBe(true);
        const rainTween = tweens.add.mock.calls.map(([config]) => config as { alpha: number; duration: number })
            .find(config => config.alpha === SQUARE_WEATHER_LOOK.rain.alpha);
        expect(rainTween?.duration).toBe(800);
        expect(tweens.add).toHaveBeenCalledTimes(objects.length);
    });

    it('takes every layer down', () => {
        const { scene, objects } = fakeScene();
        mountSquareWeather(scene, 'rain', { reducedMotion: false, random: stream() }).destroy();
        expect(objects.every(o => o.destroyed)).toBe(true);
    });
});

describe('square weather look — heat', () => {
    it('keeps the haze and adds cloud shade with a pale silhouette above each', () => {
        stubCanvas();
        const { scene, objects, textures } = fakeScene();
        const look = mountSquareWeather(scene, 'sun', { reducedMotion: false });

        const tints = objects.filter(o => o.kind === 'rectangle');
        expect(tints.map(t => [t.color, t.alpha])).toEqual(STORY_LIGHT_TINTS.heat.map(t => [t.color, t.alpha]));
        const { clouds } = SQUARE_WEATHER_LOOK.heat;
        expect(look.clouds).toBe(clouds.count);
        expect(look.rain).toBeNull();
        expect(textures.size).toBe(clouds.count);
        const shade = objects.filter(o => o.kind === 'image' && o.tint === clouds.shade.color);
        const high = objects.filter(o => o.kind === 'image' && o.tint === clouds.silhouette.color);
        expect(shade).toHaveLength(clouds.count);
        expect(high).toHaveLength(clouds.count);
        expect(shade.every(o => o.alpha === clouds.shade.alpha)).toBe(true);
        // The silhouettes are over the shade, and over the haze; the rain's depth is above both.
        expect(Math.min(...high.map(o => o.depth))).toBeGreaterThan(Math.max(...shade.map(o => o.depth)));
        expect(Math.min(...shade.map(o => o.depth))).toBeGreaterThan(Math.max(...tints.map(t => t.depth)));
        // Cloud art is a brief, not a load: nothing is fetched until it ships.
        expect(SQUARE_CLOUD_ART_BRIEF.shipped).toBe(false);
        expect(shade.every(o => o.key?.startsWith('square-weather:cloud:'))).toBe(true);
    });

    it('drifts the clouds, and the shade keeps to the ground under a moving camera', () => {
        stubCanvas();
        const { scene, objects } = fakeScene();
        const look = mountSquareWeather(scene, 'sun', { reducedMotion: false });
        const shade = () => objects.filter(o => o.tint === SQUARE_WEATHER_LOOK.heat.clouds.shade.color).map(o => [o.x, o.y]);
        const start = shade();
        look.update(1000 / 60);
        const drifted = shade();
        expect(drifted).not.toEqual(start);

        const still = fakeScene();
        const calm = mountSquareWeather(still.scene, 'sun', { reducedMotion: true });
        const calmShade = () => still.objects.filter(o => o.tint === SQUARE_WEATHER_LOOK.heat.clouds.shade.color).map(o => [o.x, o.y]);
        const at = calmShade();
        for (let frame = 0; frame < 60; frame++) calm.update(16);
        expect(calmShade()).toEqual(at);
        // A camera that moves 4 px right sees the ground's shade 4 px further left (none at a wrap here).
        still.camera.scrollX = 4;
        calm.update(16);
        calmShade().forEach(([x], i) => expect(x).toBeCloseTo(at[i][0] - 4));
    });

    it('wraps the clouds round a loop a little bigger than the view, so the view always has some', () => {
        const camera = { width: 1920, height: 1080, zoom: 3, scrollX: 0, scrollY: 0 };
        const margin = 200;
        // The view in scroll-factor-0 px at zoom 3: 640x360 round the middle.
        for (const scroll of [0, 333, -5000, 12345.6]) {
            for (let i = 0; i < SQUARE_WEATHER_LOOK.heat.clouds.count; i++) {
                const at = cloudScreenPoint(cloudSeat(i), { x: 90, y: -40 }, { ...camera, scrollX: scroll, scrollY: scroll / 2 }, 1, margin);
                expect(at.x).toBeGreaterThanOrEqual(640 - margin);
                expect(at.x).toBeLessThan(1280 + margin);
                expect(at.y).toBeGreaterThanOrEqual(360 - margin);
                expect(at.y).toBeLessThan(720 + margin);
            }
        }
        expect(wrapInto(-1, 0, 10)).toBe(9);
        expect(wrapInto(25, 10, 10)).toBe(15);
        expect(wrapInto(5, 0, 0)).toBe(0);
    });

    it('builds every cloud from the same fixed puffs, wider than tall', () => {
        expect(cloudPuffs(2)).toEqual(cloudPuffs(2));
        for (let i = 0; i < 5; i++) {
            const puffs = cloudPuffs(i);
            expect(puffs.length).toBeGreaterThanOrEqual(4);
            const span = Math.max(...puffs.map(p => p.dx)) - Math.min(...puffs.map(p => p.dx));
            const rise = Math.max(...puffs.map(p => p.dy)) - Math.min(...puffs.map(p => p.dy));
            expect(span).toBeGreaterThan(rise);
            expect(puffs.every(p => p.r > 0)).toBe(true);
        }
    });

    it('keeps the haze alone where there is no canvas to paint a cloud on', () => {
        const { scene, objects } = fakeScene({ canvas: false });
        const look = mountSquareWeather(scene, 'sun', { reducedMotion: false });
        expect(look.clouds).toBe(0);
        expect(objects.filter(o => o.kind === 'rectangle')).toHaveLength(STORY_LIGHT_TINTS.heat.length);
        look.update(16);
        look.destroy();
        expect(objects.every(o => o.destroyed)).toBe(true);
    });
});

/** The hub's half, driven on a stand-in as `hub-story-moments.spec.ts` does. */
function hubStandIn(opts: { storyWeather: SquareWeather | null }) {
    stubCanvas();
    const { scene: phaser, objects } = fakeScene();
    const order: string[] = [];
    const frames: ((time: number, delta: number) => void)[] = [];
    let pin: SquareWeather | undefined;
    const storyDirector = {
        squareWeather: vi.fn(async () => pin ?? opts.storyWeather),
        squareWeatherPin: () => pin,
        pinSquareWeather: (weather: SquareWeather | undefined) => void (pin = weather),
    };
    const script = { cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } } };
    const hub = Object.assign(Object.create(HubWorldScene.prototype), phaser, {
        hubVisitId: 0,
        crashReports: fakeCrashReports(),
        db: { saveGeneration: 0 },
        auth: { accountVersion: 0, isSignedIn: () => false },
        scene: { isActive: () => true },
        events: { on: (_event: string, fn: (time: number, delta: number) => void) => frames.push(fn), off: vi.fn() },
        session: { isActive: () => false, hasCompany: () => false },
        progress: { whenLoaded: async () => undefined },
        storyState: { hasBeat: async () => true, cast: async () => script.cast },
        save: { getStoryFlag: async () => true },
        storyDirector,
        effectiveReducedMotion: () => false,
        buildStoryScript: async () => script,
        raiseStoryMoment: async () => ({ beat: { id: 'act2.two-weathers' } }),
        recordStoryBeat: vi.fn(async () => undefined),
        playAct2Square: vi.fn(async () => {
            const look = (hub as unknown as { squareWeatherLook?: { look: { weather: SquareWeather } } }).squareWeatherLook;
            order.push(`scene with ${look?.look.weather ?? 'no weather'}`);
        }),
    }) as HubWorldScene;
    const call = (method: string) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method].apply(hub, []);
    const weather = () => (hub as unknown as { squareWeatherLook?: { look: { weather: SquareWeather } } }).squareWeatherLook?.look.weather ?? null;
    return { hub, call, order, objects, frames, storyDirector, weather };
}

describe('the square mounts the weather the lines describe', () => {
    it.each(['rain', 'sun'] as const)('plays Two weathers on a %s day under that day', async day => {
        const { call, order, weather } = hubStandIn({ storyWeather: day });
        expect(await call('maybePlayStoryCutscenes')).toBe('act2.two-weathers');
        expect(order).toEqual([`scene with ${day}`]);
        await call('refreshSquareWeather');
        expect(weather()).toBe(day);
    });

    it('mounts the rain its fallback lines describe when the story has no day to read, and keeps it after', async () => {
        const { call, order, weather, objects } = hubStandIn({ storyWeather: null });
        await call('maybePlayStoryCutscenes');
        expect(order).toEqual(['scene with rain']);
        // The entry's own refresh after the beat: the story still has no day, the rain stays.
        await call('refreshSquareWeather');
        expect(weather()).toBe('rain');
        expect(objects.filter(o => o.name === 'square-weather:rain' && !o.destroyed)).toHaveLength(1);
    });

    it('steps the look every frame, and redraws at once when the dev tools pin a day', async () => {
        const { call, weather, frames, storyDirector, objects } = hubStandIn({ storyWeather: 'rain' });
        // The first refresh of a visit arms the pin watch; a second does not arm another.
        await call('refreshSquareWeather');
        await call('refreshSquareWeather');
        const tick = async () => {
            for (const frame of [...frames]) frame(0, 16);
            await new Promise(resolve => setTimeout(resolve, 0));
        };
        const rain = objects.find(o => o.name === 'square-weather:rain')!;
        await tick();
        expect(rain.lines).toBeGreaterThan(0);

        storyDirector.pinSquareWeather('sun');
        await tick();
        expect(weather()).toBe('sun');
        expect(rain.destroyed).toBe(true);
        expect(objects.some(o => o.kind === 'image' && !o.destroyed)).toBe(true);

        storyDirector.pinSquareWeather(undefined);
        await tick();
        expect(weather()).toBe('rain');
    });
});

/**
 * The square fades in on its weather (owner playtest 2026-11-29: the rain
 * "flashes over the scene once it loads in"): the reveal's wait
 * (`outdoorLightingReady`) holds on this visit's weather read and mount, up
 * to `BALANCE.squareWeatherReadyCapMs`, on a fake clock.
 */
describe('the square fades in only when its weather is up', () => {
    afterEach(() => vi.useRealTimers());

    type Report = { weather: SquareWeather | null; gate: string; readyAt: number; rain: { drops: number; splashes: number } | null } | null;
    const staged = (hub: HubWorldScene) => hub as unknown as { squareWeatherStaging?: Promise<void>; squareWeatherEntryReport(): Report };

    it('waits for the rain to be falling before the reveal goes ahead', async () => {
        vi.useFakeTimers();
        const { hub, call, storyDirector, weather } = hubStandIn({ storyWeather: 'rain' });
        let answer!: (weather: SquareWeather) => void;
        storyDirector.squareWeather.mockImplementationOnce(() => new Promise<SquareWeather>(resolve => (answer = resolve)));
        staged(hub).squareWeatherStaging = call('refreshSquareWeather') as Promise<void>;
        let revealed = false;
        void call('outdoorLightingReady').then(() => (revealed = true));
        await vi.advanceTimersByTimeAsync(BALANCE.squareWeatherReadyCapMs - 100);
        expect(revealed).toBe(false);
        answer('rain');
        await vi.advanceTimersByTimeAsync(0);
        expect(revealed).toBe(true);
        expect(weather()).toBe('rain');
        const report = staged(hub).squareWeatherEntryReport();
        expect(report).toMatchObject({ weather: 'rain', gate: 'ready' });
        expect(report!.rain!.drops).toBeGreaterThan(0);
        expect(report!.rain!.splashes).toBeGreaterThan(0);
    });

    it('fades in without it past the cap, reports, and crossfades the rain in when the read lands', async () => {
        vi.useFakeTimers();
        const { hub, call, storyDirector, weather, objects } = hubStandIn({ storyWeather: 'rain' });
        const crashReports = (hub as unknown as { crashReports: { reportRejection: ReturnType<typeof vi.fn> } }).crashReports;
        const reported = vi.spyOn(crashReports, 'reportRejection');
        let answer!: (weather: SquareWeather) => void;
        storyDirector.squareWeather.mockImplementationOnce(() => new Promise<SquareWeather>(resolve => (answer = resolve)));
        staged(hub).squareWeatherStaging = call('refreshSquareWeather') as Promise<void>;
        let revealed = false;
        void call('outdoorLightingReady').then(() => (revealed = true));
        await vi.advanceTimersByTimeAsync(BALANCE.squareWeatherReadyCapMs);
        expect(revealed).toBe(true);
        expect(weather()).toBeNull();
        expect(staged(hub).squareWeatherEntryReport()).toMatchObject({ weather: null, gate: 'timed-out', rain: null });
        expect(reported).toHaveBeenCalledWith('hub/square-weather-ready');

        answer('rain');
        await vi.advanceTimersByTimeAsync(0);
        expect(weather()).toBe('rain');
        // Late, so faded in over the square rather than popped.
        expect(objects.find(o => o.name === 'square-weather:rain' && !o.destroyed)!.alpha).toBe(0);
    });

    it('a day with no weather opens the gate at once', async () => {
        vi.useFakeTimers();
        const { hub, call } = hubStandIn({ storyWeather: null });
        staged(hub).squareWeatherStaging = call('refreshSquareWeather') as Promise<void>;
        let revealed = false;
        void call('outdoorLightingReady').then(() => (revealed = true));
        await vi.advanceTimersByTimeAsync(0);
        expect(revealed).toBe(true);
        expect(staged(hub).squareWeatherEntryReport()).toMatchObject({ weather: null, gate: 'ready' });
    });
});
