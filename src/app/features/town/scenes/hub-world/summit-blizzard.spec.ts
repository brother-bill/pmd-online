import { describe, expect, it, vi } from 'vitest';
import { WEATHER_OVERLAYS, type SheetWeatherSpec } from '../../../dungeon/config/weather-overlays.config';
import { BACKDROP_UNDER_CAST_DEPTH, STORY_LIGHT_DEPTH, type HeldBlack } from '../../../story/scenes/story-staging';
import { SUMMIT_BLIZZARD, SummitBlizzard, weatherSkyTexture } from './summit-blizzard';
import { SUMMIT_STAGING } from '../../../story/scenes/summit-staging';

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
            rectangle: vi.fn((x: number, y: number, w: number, h: number, color: number) => {
                const rect = fake('rect', { color, x, y, w, h });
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
    // The painting covers the 320×180 camera at scale 1, offset by nothing.
    const held = {
        hasBackdrop: painting,
        flare: vi.fn(async () => undefined),
        screenPoint: (at: { x: number; y: number }) => ({ x: at.x, y: at.y }),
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
        // The whiteout is up at once, and still.
        expect(blizzard!.drifts.every(sheet => sheet.alpha > 0)).toBe(true);
        await blizzard!.gust();
        expect(held.flare).not.toHaveBeenCalled();
        const tiles = made.filter(object => object.kind === 'tile');
        expect(tiles).toHaveLength(2);
        frame(500);
        for (const tile of tiles) expect([tile['tilePositionX'], tile['tilePositionY']]).toEqual([0, 0]);
    });

    it('is the overcast and the whiteout alone with no sky loader', () => {
        const { blizzard, made } = harness({ sky: false });
        expect(blizzard!.skies).toEqual([]);
        expect(made.every(object => object.kind === 'rect')).toBe(true);
        expect(made).toHaveLength(1 + blizzard!.drifts.length);
    });

    it('whites out both sides of the ground and the sky, under the cast, and leaves the pair\'s snow and the rocks above clear', () => {
        const { blizzard, tweens } = harness();
        const { drifts: D, sky: K } = SUMMIT_BLIZZARD;
        const sheets = blizzard!.drifts as unknown as Fake[];
        // The sky band and the two banks: no mound (the Observatory's fire is not on the summit).
        expect(sheets).toHaveLength(K.bands + 2 * D.bands);
        for (const sheet of sheets) expect(sheet.depth).toBe(BACKDROP_UNDER_CAST_DEPTH);
        const box = (sheet: Fake) => {
            const [x, y, w, h] = [sheet['x'], sheet['y'], sheet['w'], sheet['h']] as number[];
            return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 };
        };
        const banks = sheets.slice(K.bands).map(box);
        // Nothing of either bank reaches the pair: their frames span x 122 to 179
        // (Alakazam's idle reaches 16 px left of his mark, Tyranitar's tail 18 px right of his).
        const pair = { x0: SUMMIT_STAGING.alakazam.x - 16, x1: SUMMIT_STAGING.tyranitar.x + 18 };
        for (const bank of banks) expect(bank.x1 < pair.x0 || bank.x0 > pair.x1, `${bank.x0}..${bank.x1}`).toBe(true);
        // Each bank is full (all its sheets overlap) on the ground at the frame's sides…
        const over = (x: number, y: number) => banks.filter(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1).length;
        expect(over(40, 160)).toBe(D.bands);
        expect(over(280, 160)).toBe(D.bands);
        // …and lies on the ground only: the left rocks and the outcrop above it stay as painted.
        for (const bank of banks) expect(bank.y0).toBeGreaterThanOrEqual(D.top);
        expect(over(40, 110)).toBe(0);
        expect(over(260, 110)).toBe(0);
        // Their alphas stack to the peak, and they sway with the wind.
        const one = sheets[K.bands]!.alpha;
        expect(1 - Math.pow(1 - one, D.bands)).toBeCloseTo(D.peak);
        const sway = tweens.find(t => Array.isArray(t.targets) && t.props['repeat'] === -1);
        expect(sway?.targets).toHaveLength(2 * D.bands);
        // The sky band sits over the sky, never the ground the cast stands on.
        for (const sheet of sheets.slice(0, K.bands)) expect(box(sheet).y1).toBeLessThanOrEqual(K.bottom);
    });

    it('draws no whiteout where the painting cannot be found on screen', () => {
        const { scene, held } = harness();
        (held as unknown as { screenPoint: () => null }).screenPoint = () => null;
        const again = SummitBlizzard.over({ scene: scene as unknown as Phaser.Scene, held, reducedMotion: false });
        expect(again!.drifts).toEqual([]);
    });

    it('fades out with the lift and takes everything down, the frame listener too', async () => {
        const { blizzard, made, listeners } = harness();
        await flush();
        await blizzard!.fadeOut(900);
        expect((blizzard!.overcast as unknown as Fake).alpha).toBe(0);
        for (const sheet of blizzard!.drifts) expect(sheet.alpha).toBe(0);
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
