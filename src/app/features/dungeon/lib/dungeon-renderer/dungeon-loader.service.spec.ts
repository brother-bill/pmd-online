import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonLoaderService } from './dungeon-loader.service';

/**
 * Tileset loading, and specifically WHOSE failure counts.
 *
 * Phaser's loader is one shared queue per scene, and `loaderror` fires for
 * every file in it. This service used to reject on the first one it saw,
 * whatever it was — so the 404 on `bg/manifest.json` (a sheet category the
 * CDN has not been given yet, queued by every scene through
 * `SheetLoaderService.preloadManifests`) landed in the middle of the tileset
 * fetch and took it down: `Tileset not found: TinyWoods`, thrown with the
 * TinyWoods atlas sitting on the CDN, 200, intact. Every dungeon e2e spec
 * timed out at "the floor never staged", and the badge work this spec was
 * written alongside could not be verified in a real scene at all.
 *
 * The two cases below are the whole fix: somebody else's 404 is not ours,
 * and ours still is.
 */

const MAP = 'TinyWoods';
const ATLAS = `dungeon:atlas:${MAP}`;
const IMAGE = `dungeon:tiles:${MAP}`;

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
    return { fake, loader: TestBed.inject(DungeonLoaderService) };
}

describe('DungeonLoaderService', () => {
    beforeEach(() => {
        // `exists()` HEADs both files before anything is queued — that, not
        // the loaderror listener, is what answers "is this tileset real?".
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({ ok: true })),
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('loads the atlas and the plain image under their own keys', async () => {
        const { fake, loader } = setup();

        const result = await loader.load(fake.scene, MAP);

        expect(result?.state).toBe('loaded');
        expect(fake.loads).toEqual([
            {
                kind: 'atlas',
                key: ATLAS,
                urls: [
                    `https://cdn.test/tilesets/${MAP}/dungeon-atlas.png`,
                    `https://cdn.test/tilesets/${MAP}/dungeon-atlas.json`,
                ],
            },
            {
                kind: 'image',
                key: IMAGE,
                urls: [`https://cdn.test/tilesets/${MAP}/dungeon-atlas.png`],
            },
        ]);
    });

    it('coalesces preload and create requests while HEAD is pending', async () => {
        const { fake, loader } = setup();
        let release!: (value: { ok: boolean }) => void;
        const head = new Promise<{ ok: boolean }>(resolve => { release = resolve; });
        const fetchHead = vi.fn(() => head);
        vi.stubGlobal('fetch', fetchHead);

        const preload = loader.load(fake.scene, MAP);
        await Promise.resolve();
        const create = loader.load(fake.scene, MAP);
        expect(create).toBe(preload);
        expect(fetchHead).toHaveBeenCalledTimes(2);
        release({ ok: true });

        const [preloaded, created] = await Promise.all([preload, create]);
        expect(preloaded?.state).toBe('loaded');
        expect(created).toBe(preloaded);
        expect(loader.get(MAP)).toBe(created);
        expect(fake.loads.map(file => file.key)).toEqual([ATLAS, IMAGE]);
        expect(fake.startCount()).toBe(1);
    });

    it('coalesces a create request while the preload atlas batch is in flight', async () => {
        const { fake, loader } = setup();
        fake.deferLoads(true);
        const start = fake.scene.load.start.bind(fake.scene.load);
        const started = new Promise<void>(resolve => {
            vi.spyOn(fake.scene.load, 'start').mockImplementation(() => { start(); resolve(); return fake.scene.load; });
        });
        const preload = loader.load(fake.scene, MAP);
        await started;
        const create = loader.load(fake.scene, MAP);
        expect(create).toBe(preload);
        fake.flush();

        const [preloaded, created] = await Promise.all([preload, create]);
        expect(preloaded?.state).toBe('loaded');
        expect(created).toBe(preloaded);
        expect(fake.loads.map(file => file.key)).toEqual([ATLAS, IMAGE]);
        expect(fake.startCount()).toBe(1);
    });

    it('shares a genuine atlas failure between overlapping requests and permits retry', async () => {
        const { fake, loader } = setup();
        fake.failLoads(ATLAS);
        const preload = loader.load(fake.scene, MAP);
        const create = loader.load(fake.scene, MAP);
        expect(create).toBe(preload);
        expect(await Promise.all([preload, create])).toEqual([undefined, undefined]);
        expect(loader.get(MAP)?.state).toBe('error');
        const retry = fakePhaserScene(makeSpriteManifest(['Idle']));
        expect((await loader.load(retry.scene, MAP))?.state).toBe('loaded');
    });

    it('shares the preload result when Phaser starts create from COMPLETE before publication', async () => {
        const { fake, loader } = setup();
        fake.deferLoads(true);
        let create!: ReturnType<DungeonLoaderService['load']>;
        // SceneManager installs this listener before starting its loader; the
        // service COMPLETE listener runs later, and publishes on a microtask.
        fake.scene.load.once('complete', () => { create = loader.load(fake.scene, MAP); });
        const start = fake.scene.load.start.bind(fake.scene.load);
        const started = new Promise<void>(resolve => {
            vi.spyOn(fake.scene.load, 'start').mockImplementation(() => { start(); resolve(); return fake.scene.load; });
        });
        const preload = loader.load(fake.scene, MAP);
        await started;
        fake.flush();
        expect(create).toBe(preload);
        const [preloaded, created] = await Promise.all([preload, create]);
        expect(created?.state).toBe('loaded');
        expect(created).toBe(preloaded);
        expect(loader.get(MAP)).toBe(created);
    });

    it('does not coalesce a restarted visit with cancelled HEAD work still settling', async () => {
        const { fake, loader } = setup();
        let release!: (value: { ok: boolean }) => void;
        const head = new Promise<{ ok: boolean }>(resolve => { release = resolve; });
        vi.stubGlobal('fetch', vi.fn(() => head));
        const outgoing = loader.load(fake.scene, MAP);
        await Promise.resolve();
        fake.fireSceneEvent('shutdown');
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
        // No await of the cancelled request before this same-instance restart.
        const incoming = loader.load(fake.scene, MAP);
        expect(incoming).not.toBe(outgoing);
        const sharedIncoming = loader.load(fake.scene, MAP);
        expect(sharedIncoming).toBe(incoming);
        expect(await outgoing).toBeUndefined();
        const loaded = await incoming;
        expect(loaded?.state).toBe('loaded');
        release({ ok: true });
        await head;
        await Promise.resolve();
        expect(loader.get(MAP)).toBe(loaded);
        expect(fake.loads.map(file => file.key)).toEqual([ATLAS, IMAGE]);
    });

    it('survives another file 404ing in the same batch', async () => {
        const { fake, loader } = setup();
        // What actually happens today: `bg/` has no manifest on the CDN.
        fake.failLoads('sheet_bg_manifest');
        fake.scene.load.atlas('sheet_bg_manifest', 'https://cdn.test/bg/manifest.json', '');

        const result = await loader.load(fake.scene, MAP);

        expect(result?.state).toBe('loaded');
        expect(loader.get(MAP)?.error).toBeUndefined();
    });

    it('still fails when the tileset itself 404s', async () => {
        const { fake, loader } = setup();
        fake.failLoads(ATLAS);

        const result = await loader.load(fake.scene, MAP);

        expect(result).toBeUndefined();
        expect(loader.get(MAP)?.state).toBe('error');
    });

    it('reports the miss before queuing anything when the files are absent', async () => {
        const { fake, loader } = setup();
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({ ok: false })),
        );

        const result = await loader.load(fake.scene, 'NoSuchDungeon');

        expect(result).toBeUndefined();
        expect(fake.loads).toEqual([]);
        expect(loader.get('NoSuchDungeon')?.error).toBe('Missing atlas files');
    });

    it.each(['shutdown', 'destroy'])('settles an interrupted swatch batch on %s and permits a later visit', async event => {
        const { fake, loader } = setup();
        fake.deferLoads(true);
        const started = new Promise<void>(resolve => { vi.spyOn(fake.scene.load, 'start').mockImplementation(() => { resolve(); return fake.scene.load; }); });
        const outgoing = loader.load(fake.scene, MAP);
        await started;
        fake.fireSceneEvent(event);
        expect(await outgoing).toBeUndefined();
        expect(loader.get(MAP)).toBeUndefined();
        const incoming = setup().fake;
        expect((await loader.load(incoming.scene, MAP))?.state).toBe('loaded');
        // An old COMPLETE must not overwrite the incoming entry.
        fake.flush();
        expect(loader.get(MAP)?.state).toBe('loaded');
    });

    it('settles shutdown during HEAD without queueing into a restarted loader', async () => {
        const { fake, loader } = setup();
        let release!: (value: { ok: boolean }) => void;
        const head = new Promise<{ ok: boolean }>(resolve => { release = resolve; });
        vi.stubGlobal('fetch', vi.fn(() => head));
        const outgoing = loader.load(fake.scene, MAP);
        await Promise.resolve();
        fake.fireSceneEvent('shutdown');
        expect(await outgoing).toBeUndefined();
        expect(fake.loads).toEqual([]);
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
        const incoming = await loader.load(fake.scene, MAP);
        expect(incoming?.state).toBe('loaded');
        const loads = [...fake.loads];
        release({ ok: true });
        await head;
        await Promise.resolve();
        expect(fake.loads).toEqual(loads);
        expect(loader.get(MAP)).toBe(incoming);
    });

    it('keeps a replacement request owned when an older visit cancels', async () => {
        const { fake: outgoingScene, loader } = setup();
        outgoingScene.deferLoads(true);
        const started = new Promise<void>(resolve => { vi.spyOn(outgoingScene.scene.load, 'start').mockImplementation(() => { resolve(); return outgoingScene.scene.load; }); });
        const outgoing = loader.load(outgoingScene.scene, MAP);
        await started;
        const incomingScene = setup().fake;
        const incoming = await loader.load(incomingScene.scene, MAP);
        outgoingScene.fireSceneEvent('shutdown');
        expect(await outgoing).toBeUndefined();
        expect(loader.get(MAP)).toBe(incoming);
    });

});

/**
 * iPhone audit F5: the tileset's HEAD probe and its atlas batch had no time
 * limit, and a tileset that did not load threw "Tileset not found" out of
 * the floor build. Both now carry the scene's file bound, and a tileset
 * that does not load is worn by a stand-in.
 */
describe('DungeonLoaderService on a degraded link (iPhone audit F5)', () => {
    const LIMIT = BALANCE.sceneLoading.fileTimeoutMs;
    const STAND_IN = 'ConcealedRuins';

    /** A HEAD that never answers, until its signal aborts it. */
    function hangingFetch() {
        const signals: AbortSignal[] = [];
        const fetchHead = vi.fn((_url: string, init?: RequestInit) => new Promise<{ ok: boolean }>((_resolve, reject) => {
            const signal = init?.signal;
            if (signal) signals.push(signal);
            signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
        }));
        return { fetchHead, signals };
    }

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('a HEAD probe that hangs answers false at the scene file bound, and aborts its requests', async () => {
        vi.useFakeTimers();
        const { loader } = setup();
        const { fetchHead, signals } = hangingFetch();
        vi.stubGlobal('fetch', fetchHead);

        let answer: boolean | undefined;
        void loader.exists(MAP).then(value => (answer = value));
        await vi.advanceTimersByTimeAsync(LIMIT - 1);
        expect(answer).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);

        expect(answer).toBe(false);
        expect(signals).toHaveLength(2);
        expect(signals.every(signal => signal.aborted)).toBe(true);
    });

    it('a cancelled caller still aborts the bounded probe', async () => {
        const { loader } = setup();
        const { fetchHead, signals } = hangingFetch();
        vi.stubGlobal('fetch', fetchHead);
        const caller = new AbortController();

        const answer = loader.exists(MAP, caller.signal);
        caller.abort();

        expect(await answer).toBe(false);
        expect(signals.every(signal => signal.aborted)).toBe(true);
    });

    it('gives every file of the tileset batch the scene file bound before the loader starts', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
        const { fake, loader } = setup();
        // Phaser's queue: each file carries its own `timeout: 0`.
        const list = new Set<{ key: string; xhrSettings: { timeout?: number } }>();
        const load = fake.scene.load as unknown as {
            list: typeof list;
            atlas: (key: string, image: string, json: string) => void;
            image: (key: string, url: string) => void;
        };
        load.list = list;
        const atlas = load.atlas;
        const image = load.image;
        load.atlas = (key, png, json) => { list.add({ key, xhrSettings: { timeout: 0 } }); atlas(key, png, json); };
        load.image = (key, url) => { list.add({ key, xhrSettings: { timeout: 0 } }); image(key, url); };
        // Another file already given a bound keeps its own.
        list.add({ key: 'bounded', xhrSettings: { timeout: 5 } });
        let atStart: Record<string, number | undefined> = {};
        const start = fake.scene.load.start.bind(fake.scene.load);
        vi.spyOn(fake.scene.load, 'start').mockImplementation(() => {
            atStart = Object.fromEntries([...list].map(file => [file.key, file.xhrSettings.timeout]));
            start();
            return fake.scene.load;
        });

        expect((await loader.load(fake.scene, MAP))?.state).toBe('loaded');
        expect(atStart).toEqual({ bounded: 5, [ATLAS]: LIMIT, [IMAGE]: LIMIT });
    });

    it('wears the first stand-in that loads when the tileset itself fails', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
        const { fake, loader } = setup();
        fake.failLoads(ATLAS);

        const choice = await loader.loadOrStandIn(fake.scene, MAP, [MAP, STAND_IN, 'TinyWoods']);

        expect(choice).toEqual({ mapName: STAND_IN, standInFor: MAP });
        expect(loader.get(STAND_IN)?.state).toBe('loaded');
        expect(loader.loadedNames()).toEqual([STAND_IN]);
    });

    it('wears a stand-in when the HEAD probe times out, at one bound per tileset', async () => {
        vi.useFakeTimers();
        const { fake, loader } = setup();
        const { fetchHead } = hangingFetch();
        vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
            url.includes(`/${MAP}/`) ? fetchHead(url, init) : Promise.resolve({ ok: true })));

        let choice: Awaited<ReturnType<DungeonLoaderService['loadOrStandIn']>> | 'pending' = 'pending';
        void loader.loadOrStandIn(fake.scene, MAP, [STAND_IN]).then(value => (choice = value));
        await vi.advanceTimersByTimeAsync(LIMIT);

        expect(choice).toEqual({ mapName: STAND_IN, standInFor: MAP });
        expect(loader.get(MAP)?.state).toBe('error');
    });

    it('asks for no stand-in when the tileset loads', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
        const { fake, loader } = setup();

        expect(await loader.loadOrStandIn(fake.scene, MAP, [STAND_IN])).toEqual({ mapName: MAP });
        expect(fake.loads.map(file => file.key)).toEqual([ATLAS, IMAGE]);
    });

    it('tries no stand-in, not even a cached one, when the scene shut down mid-load', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
        const { fake, loader } = setup();
        expect((await loader.load(fake.scene, STAND_IN))?.state).toBe('loaded');
        fake.deferLoads(true);
        const started = new Promise<void>(resolve => {
            vi.spyOn(fake.scene.load, 'start').mockImplementation(() => { resolve(); return fake.scene.load; });
        });

        const choice = loader.loadOrStandIn(fake.scene, MAP, [STAND_IN]);
        await started;
        fake.fireSceneEvent('shutdown');

        expect(await choice).toBeUndefined();
    });

    it('answers undefined when neither the tileset nor any stand-in loads', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
        const { fake, loader } = setup();

        expect(await loader.loadOrStandIn(fake.scene, MAP, [STAND_IN])).toBeUndefined();
        expect(loader.loadedNames()).toEqual([]);
    });
});

/**
 * Sentry PMD-ONLINE-8D (2026.12.08, 10 in a day): "Tileset not found:
 * TinyWoods, and no stand-in loaded", out of `buildDungeon` on a re-entry.
 * Tiny Woods is the last stand-in (`TILESET_STAND_IN`), so a Tiny Woods
 * floor has nothing behind its own atlas; the scene freed that atlas on the
 * way out, and a re-entry whose fetch failed found neither it nor anything
 * else. Beside it, PMD-ONLINE-BJ: the same atlas removed under a live
 * sprite. The stand-in now stays, and a tileset whose texture went some
 * other way is fetched again rather than answered 'loaded' over nothing.
 */
describe('DungeonLoaderService across runs (Sentry PMD-ONLINE-8D)', () => {
    const OTHER = 'MtBlaze';

    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('never frees the last stand-in, by name or in a sweep', async () => {
        const { fake, loader } = setup();
        expect((await loader.load(fake.scene, MAP))?.state).toBe('loaded');
        expect((await loader.load(fake.scene, OTHER))?.state).toBe('loaded');

        loader.unloadAllExcept(fake.scene, OTHER);
        loader.unload(fake.scene, MAP);

        expect(fake.liveTextureKeys()).toEqual(expect.arrayContaining([ATLAS, IMAGE]));
        expect(loader.get(MAP)?.state).toBe('loaded');
        // Every other tileset is still freed as before.
        loader.unloadAllExcept(fake.scene, MAP);
        expect(fake.liveTextureKeys()).not.toContain(`dungeon:atlas:${OTHER}`);
        expect(loader.get(OTHER)).toBeUndefined();
    });

    it('a Tiny Woods re-entry whose fetch would fail builds on the atlas it kept, asking nothing', async () => {
        const { fake, loader } = setup();
        expect(await loader.loadOrStandIn(fake.scene, MAP, [MAP])).toEqual({ mapName: MAP });
        // Leave (the visit's loads are over), sweep, come back on a link
        // that now fails the atlas.
        fake.fireSceneEvent('shutdown');
        loader.unloadAllExcept(fake.scene, OTHER);
        fake.failLoads(ATLAS, IMAGE);
        const requests = fake.loads.length;

        expect(await loader.loadOrStandIn(fake.scene, MAP, [MAP])).toEqual({ mapName: MAP });
        expect(fake.loads).toHaveLength(requests);
    });

    it('fetches a tileset again when its texture went from under the cache, and answers once it is back', async () => {
        const { fake, loader } = setup();
        expect((await loader.load(fake.scene, OTHER))?.state).toBe('loaded');
        fake.scene.textures.remove(`dungeon:atlas:${OTHER}`);

        const again = await loader.load(fake.scene, OTHER);

        expect(again?.state).toBe('loaded');
        expect(fake.scene.textures.exists(`dungeon:atlas:${OTHER}`)).toBe(true);
        // The atlas twice; the plain image, still in the cache, once.
        expect(fake.loads.map(file => file.key)).toEqual([
            `dungeon:atlas:${OTHER}`, `dungeon:tiles:${OTHER}`, `dungeon:atlas:${OTHER}`,
        ]);
    });

    it('a tileset whose texture went and will not come back is worn by a stand-in, never answered loaded', async () => {
        const { fake, loader } = setup();
        expect((await loader.load(fake.scene, OTHER))?.state).toBe('loaded');
        expect((await loader.load(fake.scene, MAP))?.state).toBe('loaded');
        fake.scene.textures.remove(`dungeon:atlas:${OTHER}`);
        fake.failLoads(`dungeon:atlas:${OTHER}`);

        expect(await loader.loadOrStandIn(fake.scene, OTHER, [MAP])).toEqual({ mapName: MAP, standInFor: OTHER });
        expect(loader.get(OTHER)?.state).toBe('error');
    });
});

/**
 * Sentry PMD-ONLINE-BJ (2026-12-08): `dungeon:atlas:TinyWoods` was removed
 * while a live DungeonScene's tiles still drew it. The loader is the game's,
 * and every floor build ends by unloading every tileset but its own, so an
 * atlas a live scene still draws stays until nothing does.
 */
describe('DungeonLoaderService.unload', () => {
    // Not Tiny Woods: the last stand-in is never freed (PMD-ONLINE-8D, above).
    const FREED = 'MtSteel';
    const FREED_ATLAS = `dungeon:atlas:${FREED}`;
    const FREED_IMAGE = `dungeon:tiles:${FREED}`;
    const OTHER = 'LushPrairie';
    const RUNNING = 5;
    const SHUTDOWN = 8;

    beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true }))));
    afterEach(() => vi.unstubAllGlobals());

    /** Give the fake scene a manager whose scenes draw these objects. */
    function withScenes(scene: object, scenes: { status: number; list: unknown[] }[]): void {
        Object.assign(scene, {
            scene: {
                manager: {
                    scenes: scenes.map(s => ({ sys: { settings: { status: s.status }, displayList: { list: s.list } } })),
                },
            },
        });
    }

    it('keeps a tileset a live scene still draws, and frees it once nothing does', async () => {
        const { fake, loader } = setup();
        await loader.load(fake.scene, FREED);
        await loader.load(fake.scene, OTHER);
        // A tile of the floor being left, inside the renderer's container.
        const display: unknown[] = [{ type: 'Container', list: [{ type: 'Sprite', texture: { key: FREED_ATLAS } }] }];
        withScenes(fake.scene, [{ status: RUNNING, list: display }]);

        loader.unloadAllExcept(fake.scene, OTHER);

        expect(fake.scene.textures.exists(FREED_ATLAS)).toBe(true);
        expect(fake.scene.textures.exists(FREED_IMAGE)).toBe(true);
        expect(loader.loadedNames()).toContain(FREED);

        display.length = 0;
        loader.unloadAllExcept(fake.scene, OTHER);

        expect(fake.scene.textures.exists(FREED_ATLAS)).toBe(false);
        expect(fake.scene.textures.exists(FREED_IMAGE)).toBe(false);
        expect(loader.loadedNames()).toEqual([OTHER]);
    });

    it('frees a tileset only a shut-down scene drew (its own floor, at its shutdown)', async () => {
        const { fake, loader } = setup();
        await loader.load(fake.scene, FREED);
        withScenes(fake.scene, [{ status: SHUTDOWN, list: [{ type: 'Image', texture: { key: FREED_ATLAS } }] }]);

        loader.unload(fake.scene, FREED);

        expect(fake.scene.textures.exists(FREED_ATLAS)).toBe(false);
        expect(loader.loadedNames()).toEqual([]);
    });
});
