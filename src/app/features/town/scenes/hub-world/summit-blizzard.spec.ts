import { describe, expect, it, vi } from 'vitest';
import { WEATHER_OVERLAYS, type SheetWeatherSpec } from '../../../dungeon/config/weather-overlays.config';
import { BACKDROP_UNDER_CAST_DEPTH, STORY_LIGHT_DEPTH, type HeldBlack } from '../../../story/scenes/story-staging';
import { SUMMIT_BLIZZARD, SummitBlizzard, weatherSkyTexture } from './summit-blizzard';

/**
 * A3-7e's blizzard over the summit's painting (`summit-blizzard.ts`): the
 * overcast under the cast, the dungeon's snow and wind skies over it, gusts
 * through the held black's flare, and everything taken down with the scene.
 */

interface Fake {
    kind: string;
    key?: string;
    alpha: number;
    depth: number;
    color?: number;
    active: boolean;
    blend?: string;
    [k: string]: unknown;
}

function fake(kind: string, extra: Partial<Fake> = {}): Fake {
    const object: Fake = { kind, alpha: 1, depth: 0, active: true, ...extra };
    const chain = (fn: (...args: unknown[]) => void) => (...args: unknown[]) => {
        fn(...args);
        return object;
    };
    Object.assign(object, {
        setScrollFactor: chain(() => undefined),
        setDepth: chain(depth => void (object.depth = depth as number)),
        setAlpha: chain(alpha => void (object.alpha = alpha as number)),
        setOrigin: chain(() => undefined),
        setBlendMode: chain(blend => void (object.blend = blend as string)),
        setName: chain(() => undefined),
        setTint: chain(() => undefined),
        setTileScale: chain(() => undefined),
        setFrame: chain(() => undefined),
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

function harness(opts: { painting?: boolean; still?: boolean; sky?: boolean } = {}) {
    const { painting = true, still = false, sky = true } = opts;
    const made: Fake[] = [];
    const tweens: { targets: unknown; props: Record<string, unknown> }[] = [];
    const listeners = new Map<string, Set<(time: number, delta: number) => void>>();
    const scene = {
        cameras: { main: { width: 320, height: 180, zoom: 1 } },
        add: {
            rectangle: vi.fn((_x: number, _y: number, _w: number, _h: number, color: number) => {
                const rect = fake('rect', { color });
                made.push(rect);
                return rect;
            }),
            tileSprite: vi.fn((_x: number, _y: number, _w: number, _h: number, key: string) => {
                const tile = fake('tile', { key, tilePositionX: 0, tilePositionY: 0 });
                made.push(tile);
                return tile;
            }),
        },
        tweens: {
            add: vi.fn((tween: { targets: object; onComplete?: () => void; duration?: number; [k: string]: unknown }) => {
                const { targets, onComplete, duration: _d, ease: _e, yoyo: _y, repeat, ...props } = tween;
                tweens.push({ targets, props: { ...props, ...(repeat !== undefined ? { repeat } : {}) } });
                Object.assign(targets, props);
                onComplete?.();
            }),
            killTweensOf: vi.fn(),
        },
        events: {
            on: vi.fn((event: string, fn: (time: number, delta: number) => void) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event)!.add(fn);
            }),
            off: vi.fn((event: string, fn: (time: number, delta: number) => void) => void listeners.get(event)?.delete(fn)),
        },
    };
    const held = {
        hasBackdrop: painting,
        flare: vi.fn(async () => undefined),
    } as unknown as HeldBlack;
    const asked: string[] = [];
    const skyLoader = vi.fn(async (spec: SheetWeatherSpec) => {
        asked.push(spec.key);
        return { key: `bg:${spec.key}`, frames: ['0', '1'] };
    });
    const blizzard = SummitBlizzard.over({
        scene: scene as unknown as Phaser.Scene,
        held,
        reducedMotion: still,
        ...(sky ? { sky: skyLoader } : {}),
    });
    const frame = (delta: number) => {
        for (const fn of listeners.get('update') ?? []) fn(0, delta);
    };
    return { scene, held, blizzard, made, tweens, listeners, asked, frame };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('SummitBlizzard (A3-7e)', () => {
    it('draws nothing on plain black', () => {
        const { blizzard, made } = harness({ painting: false });
        expect(blizzard).toBeNull();
        expect(made).toEqual([]);
    });

    it('lays a gray overcast over the painting and under the cast, breathing with the wind', () => {
        const { blizzard, tweens } = harness();
        const veil = blizzard!.overcast as unknown as Fake;
        expect(veil.color).toBe(SUMMIT_BLIZZARD.veilColor);
        expect(veil.depth).toBe(BACKDROP_UNDER_CAST_DEPTH);
        const breath = tweens.find(t => t.targets === veil && t.props['repeat'] === -1);
        expect(breath?.props['alpha']).toBeCloseTo(SUMMIT_BLIZZARD.veilAlpha + SUMMIT_BLIZZARD.breath);
    });

    it('brings up the dungeon\'s own snow and wind skies over the cast, under the flares, and steps them each frame', async () => {
        const { blizzard, asked, made, frame } = harness();
        await flush();
        expect(asked).toEqual([WEATHER_OVERLAYS.snow, WEATHER_OVERLAYS.hail].map(spec => (spec as SheetWeatherSpec).key));
        const tiles = made.filter(object => object.kind === 'tile');
        expect(tiles.map(tile => tile.key)).toEqual(['bg:Snow.16', 'bg:Blizzard.1']);
        for (const tile of tiles) {
            expect(tile.depth).toBe(SUMMIT_BLIZZARD.skyDepth);
            expect(tile.depth).toBeGreaterThan(STORY_LIGHT_DEPTH + 10.7);
            expect(tile.depth).toBeLessThan(STORY_LIGHT_DEPTH + 11);
        }
        expect(blizzard!.skies).toHaveLength(2);
        const before = tiles.map(tile => [tile['tilePositionX'], tile['tilePositionY']]);
        frame(500);
        expect(tiles.map(tile => [tile['tilePositionX'], tile['tilePositionY']])).not.toEqual(before);
    });

    it('gusts through the held black\'s flare', async () => {
        const { blizzard, held } = harness();
        await blizzard!.gust();
        const { color, ...opts } = SUMMIT_BLIZZARD.gust;
        expect(held.flare).toHaveBeenCalledWith(color, opts);
    });

    it('under reduced motion: no breathing, no gust, and the skies stand still', async () => {
        const { blizzard, held, tweens, made, frame } = harness({ still: true });
        await flush();
        expect(tweens.some(t => t.props['repeat'] === -1)).toBe(false);
        await blizzard!.gust();
        expect(held.flare).not.toHaveBeenCalled();
        const tiles = made.filter(object => object.kind === 'tile');
        expect(tiles).toHaveLength(2);
        frame(500);
        for (const tile of tiles) expect([tile['tilePositionX'], tile['tilePositionY']]).toEqual([0, 0]);
    });

    it('is the overcast alone with no sky loader', () => {
        const { blizzard, made } = harness({ sky: false });
        expect(blizzard!.skies).toEqual([]);
        expect(made.map(object => object.kind)).toEqual(['rect']);
    });

    it('fades out with the lift and takes everything down, the frame listener too', async () => {
        const { blizzard, made, listeners } = harness();
        await flush();
        await blizzard!.fadeOut(900);
        expect((blizzard!.overcast as unknown as Fake).alpha).toBe(0);
        blizzard!.destroy();
        for (const object of made) expect(object.active, object.kind).toBe(false);
        expect(listeners.get('update')?.size ?? 0).toBe(0);
    });
});

describe('weatherSkyTexture', () => {
    const spec = WEATHER_OVERLAYS.snow as SheetWeatherSpec;

    function sheets(ready: boolean) {
        let isReady = ready;
        return {
            isReady: vi.fn(() => isReady),
            preloadManifests: vi.fn(),
            initFromCache: vi.fn(() => void (isReady = true)),
            ensureLoaded: vi.fn(async () => true),
            frameNames: vi.fn(() => ['a', 'b']),
        };
    }

    function loaderScene() {
        const handlers: (() => void)[] = [];
        return {
            load: {
                once: vi.fn((_event: string, fn: () => void) => void handlers.push(fn)),
                isLoading: () => false,
                start: vi.fn(() => handlers.splice(0).forEach(fn => fn())),
            },
        };
    }

    it('reads the bg manifest first when this visit has not, then loads the sky as a floor does', async () => {
        const scene = loaderScene();
        const loader = sheets(false);
        const refs = await weatherSkyTexture(scene as unknown as Phaser.Scene, loader as never, spec);
        expect(loader.preloadManifests).toHaveBeenCalledWith(scene, ['bg']);
        expect(scene.load.start).toHaveBeenCalled();
        expect(loader.initFromCache).toHaveBeenCalledWith(scene, ['bg']);
        expect(loader.ensureLoaded).toHaveBeenCalledWith(scene, 'bg', spec.key, spec.fps);
        expect(refs?.frames).toEqual(['a', 'b']);
    });

    it('skips the manifest when it is already read', async () => {
        const scene = loaderScene();
        const loader = sheets(true);
        await weatherSkyTexture(scene as unknown as Phaser.Scene, loader as never, spec);
        expect(loader.preloadManifests).not.toHaveBeenCalled();
        expect(loader.ensureLoaded).toHaveBeenCalled();
    });
});
