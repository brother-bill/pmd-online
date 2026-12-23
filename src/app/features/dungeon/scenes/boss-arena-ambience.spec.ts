import { EventEmitter } from 'node:events';
import type { Scene, GameObjects } from 'phaser';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../core/services/asset.service';
import { SheetLoaderService } from '../../../core/services/sheet-loader/sheet-loader.service';
import BG_MANIFEST from '../../../../testing/fixtures/bg-manifest.json';
import { BossArenaBackdrop, type BossArenaBackdropObservation } from '../lib/boss/boss-arena-backdrop';
import { buildBossArena } from '../lib/boss/boss-arena-builder';
import { dungeonActorDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import { prefersReducedMotion, setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { ZoneAmbienceBudget } from '../../../core/scenes/district-kit/ambience/water';
import { DungeonScene } from './dungeon.scene';
import { BossFloor, type BossFloorHost } from './boss-floor';

import { SimpleDungeonRenderer } from '../lib/dungeon-renderer/simple-dungeon-renderer';
import { floorLootKey } from '../../../shared/lib/items/floor-loot-pool';

const painting = { width: 536, height: 480 };
const dry = { version: 1, slug: 'mt-blaze', painting, water: [], biome: 'cave' };
// Synthetic water exercises presentation; it makes no claim about the boss art.
const wet = { ...dry, biome: false, water: [{ id: 'probe', kind: 'still', outline: [
    { x: 120, y: 120 }, { x: 128, y: 120 }, { x: 128, y: 128 }, { x: 120, y: 128 },
] }] };
const url = (key: string) => `https://cdn.test/${key}`;
function sprite() {
    const events = new EventEmitter();
    const item = {
        width: 9999, height: 9999, visible: true,
        setOrigin: vi.fn().mockReturnThis(), setDepth: vi.fn().mockReturnThis(), setName: vi.fn().mockReturnThis(),
        setScale: vi.fn().mockReturnThis(), setCrop: vi.fn().mockReturnThis(), setFrame: vi.fn().mockReturnThis(),
        setPosition: vi.fn().mockReturnThis(), setAlpha: vi.fn().mockReturnThis(), setTint: vi.fn().mockReturnThis(),
        setVisible: vi.fn((visible: boolean) => { item.visible = visible; return item; }),
        once: events.once.bind(events), destroy: vi.fn(() => events.emit('destroy')),
    };
    return item;
}
function harness() {
    TestBed.configureTestingModule({ providers: [{ provide: AssetService, useValue: { getAssetUrl: url } }] });
    const sheets = TestBed.inject(SheetLoaderService);
    const init = vi.spyOn(sheets, 'initFromCache');
    const events = new EventEmitter();
    const load = Object.assign(new EventEmitter(), { state: 0, atlas: vi.fn(), start: vi.fn() });
    const sprites: ReturnType<typeof sprite>[] = [];
    const images: ReturnType<typeof sprite>[] = [];
    const keys = new Set<string>();
    const source = {};
    const textures = {
        exists: (key: string) => key.startsWith('boss-arena:') || keys.has(key), get: () => source,
        remove: vi.fn((key: string) => keys.delete(key)),
        createCanvas: vi.fn((key: string) => {
            keys.add(key);
            return { add: vi.fn(), refresh: vi.fn(), setFilter: vi.fn(), getContext: () => ({
                createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                putImageData: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(), fillStyle: '',
            }) };
        }),
    };
    const tile = (visible: boolean) => ({ x: 120, y: 120, visible, scene: {}, setVisible: vi.fn(function (this: { visible: boolean }, value: boolean) { this.visible = value; }) });
    const floor = tile(true), hidden = tile(false);
    const roots = [{ list: [floor, hidden] }] as unknown as GameObjects.GameObject[];
    const scene = { events, textures, load, cameras: { main: { zoom: 1 } }, anims: { exists: () => true }, cache: { json: { get: () => BG_MANIFEST } },
        add: {
            sprite: () => { const item = sprite(); sprites.push(item); return item; },
            // The soft padding round the painting (boss-arena-padding.ts).
            image: () => { const item = sprite(); images.push(item); return item; },
        } } as unknown as Scene;
    const backdrop = new BossArenaBackdrop(scene, { sheets });
    const show = () => backdrop.show('mt-blaze', buildBossArena(), roots, url, prefersReducedMotion);
    return { backdrop, show, scene, events, textures, sprites, images, sheets, init, keys, load, floor, hidden };
}
function sidecar(input: unknown = dry) {
    return vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => input }));
}
function pixels() {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ ...painting, close })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn(), getImageData: () => ({
        ...painting, data: new Uint8ClampedArray(painting.width * painting.height * 4),
    }) } as unknown as CanvasRenderingContext2D);
    return close;
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); setReducedMotionOverride(undefined); });

describe('boss-owned real ambience', () => {
    it('shows base art while the sidecar is pending, aborting replacement and shutdown without late allocation', async () => {
        const requests: { resolve: (value: object) => void; signal: AbortSignal }[] = [];
        vi.stubGlobal('fetch', vi.fn((_url: string, options: { signal: AbortSignal }) => new Promise(resolve => requests.push({ resolve, signal: options.signal }))));
        const h = harness(); await h.show();
        expect(h.backdrop.ambienceDiagnostics()?.state).toBe('loading');
        expect(h.floor.visible).toBe(false);
        await h.show(); expect(requests[0].signal.aborted).toBe(true);
        h.events.emit('shutdown'); h.backdrop.destroy();
        for (const request of requests) request.resolve({ ok: true, json: async () => dry });
        await vi.waitFor(() => expect(h.events.listenerCount('update')).toBe(0));
        expect(requests.every(request => request.signal.aborted)).toBe(true);
        expect(h.sprites).toHaveLength(2); expect(h.keys.size).toBe(0);
        expect(h.floor.visible).toBe(true); expect(h.hidden.visible).toBe(false);
        expect(h.hidden.setVisible).not.toHaveBeenCalled();
        expect(h.sprites.every(item => item.destroy.mock.calls.length === 1)).toBe(true);
    });

    it('renders dry biome effects with shared native crop, neutral grade and depth below shadows and actors', async () => {
        sidecar(); const h = harness(); await h.show();
        await vi.waitFor(() => expect(h.backdrop.ambienceDiagnostics()?.state).toBe('ready'));
        expect(h.init).toHaveBeenCalledWith(h.scene, ['bg']);
        expect(h.backdrop.ambienceDiagnostics()?.particleCount).toBeGreaterThan(0);
        expect(h.sprites[0].setCrop).toHaveBeenCalledWith(0, 0, 536, 480);
        expect(h.sprites[0].setDepth).toHaveBeenCalledWith(-1);
        for (const item of h.sprites.slice(1)) expect(item.setDepth).toHaveBeenCalledWith(-0.5);
        for (const y of [-500, 0, 72, 336, 1e6]) expect(-0.5).toBeLessThan(dungeonActorDepth(y));
        expect(-0.5).toBeLessThan(9); // PMDAnimationDriver's actual shadow plane.
        expect(h.sprites[0].setTint).not.toHaveBeenCalled();
        for (const item of h.sprites.slice(1)) expect(item.setTint).toHaveBeenLastCalledWith(0xffffff);
        expect(h.events.listenerCount('update')).toBe(1);
        setReducedMotionOverride(true); h.events.emit('update', 0, 1000);
        const positions = h.sprites.map(item => item.setPosition.mock.calls.at(-1));
        h.events.emit('update', 0, 1000);
        expect(h.sprites.map(item => item.setPosition.mock.calls.at(-1))).toEqual(positions);
        setReducedMotionOverride(false); h.events.emit('update', 0, 1000);
        expect(h.sprites.map(item => item.setPosition.mock.calls.at(-1))).not.toEqual(positions);
        h.backdrop.destroy(); expect(h.keys.size).toBe(0); expect(h.events.eventNames()).toEqual([]);
    });

    it.each([null, { ...dry, painting: { width: 1, height: 1 } }, { ...dry, slug: 'other' }, { ...dry, water: [{}] }])('keeps base art playable with invalid sidecar %j', async input => {
        sidecar(input); const h = harness(); await h.show();
        await vi.waitFor(() => expect(h.backdrop.ambienceDiagnostics()?.state).toBe('failed'));
        expect(h.sprites).toHaveLength(1); expect(h.floor.visible).toBe(false); h.backdrop.destroy();
    });

    it.each(['missing', 'fetch', 'json', 'budget'])('keeps base readiness independent of %s failure', async failure => {
        vi.stubGlobal('fetch', vi.fn(async () => {
            if (failure === 'fetch') throw new Error('offline');
            return { ok: failure !== 'missing', status: 404, json: async () => {
                if (failure === 'json') throw new Error('bad JSON'); return dry;
            } };
        }));
        if (failure === 'budget') vi.spyOn(ZoneAmbienceBudget.prototype, 'reserve').mockReturnValue(null);
        const h = harness(); await h.show();
        await vi.waitFor(() => expect(h.backdrop.ambienceDiagnostics()?.state).not.toBe('loading'));
        expect(h.floor.visible).toBe(false); expect(h.sprites[0].destroy).not.toHaveBeenCalled(); h.backdrop.destroy();
    });

    it('presents synthetic wet pixels using the original CORS painting and releases its atlas', async () => {
        const close = pixels();
        const fetcher = vi.fn(async (path: string) => path.endsWith('.json')
            ? { ok: true, json: async () => wet } : { ok: true, blob: async () => new Blob() });
        vi.stubGlobal('fetch', fetcher);
        const h = harness(); await h.show();
        await vi.waitFor(() => expect(h.backdrop.ambienceDiagnostics()?.state).toBe('ready'));
        expect(fetcher).toHaveBeenCalledWith(url('feature/zone/mt-blaze.png'), expect.objectContaining({ mode: 'cors', signal: expect.any(AbortSignal) }));
        // One read for the water, one for the soft padding round the painting;
        // each closes its bitmap and keeps none of the pixels.
        expect(close).toHaveBeenCalledTimes(2);
        expect(h.images).toHaveLength(1);
        expect(h.images[0].setDepth).toHaveBeenCalledWith(-2);
        expect(h.keys.has('boss-arena-padding:mt-blaze')).toBe(true);
        expect(h.backdrop.ambienceDiagnostics()?.regionCount).toBe(1);
        expect(h.sprites[1].setPosition).toHaveBeenCalledWith(104, 84);
        expect(h.sprites[1].setDepth).toHaveBeenCalledWith(-0.5);
        expect(h.events.listenerCount('update')).toBe(2);
        h.backdrop.destroy(); h.backdrop.destroy(); expect(h.keys.size).toBe(0);
    });

    it.each(['loaded', 'error'])('uses real sheet methods through %s completion and samples a pending motion toggle', async state => {
        sidecar({ ...dry, biome: 'ice' });
        const h = harness(); const frames = vi.spyOn(h.sheets, 'frameNames');
        await h.show(); await vi.waitFor(() => expect(h.load.atlas).toHaveBeenCalled());
        setReducedMotionOverride(true);
        if (state === 'loaded') { h.keys.add('sheet:bg:Snow.16'); h.load.emit('complete'); }
        else h.load.emit('loaderror', { key: 'sheet:bg:Snow.16' });
        await vi.waitFor(() => expect(h.backdrop.ambienceDiagnostics()?.state).toBe('ready'));
        expect(frames).toHaveBeenCalledWith('bg', 'Snow.16');
        if (state === 'loaded') {
            expect(h.sprites.length).toBeGreaterThan(1);
            const positions = h.sprites.map(item => item.setPosition.mock.calls.at(-1));
            h.events.emit('update', 0, 1000);
            expect(h.sprites.map(item => item.setPosition.mock.calls.at(-1))).toEqual(positions);
            setReducedMotionOverride(false); h.events.emit('update', 0, 1000);
            expect(h.sprites.map(item => item.setPosition.mock.calls.at(-1))).not.toEqual(positions);
        } else expect(h.sprites).toHaveLength(1);
        h.backdrop.destroy(); expect(h.events.eventNames()).toEqual([]);
    });

    it.each(['pending', 'error'])('does not await %s decorative sheet requests and allocates nothing after retirement', async state => {
        sidecar({ ...dry, biome: 'ice' });
        const h = harness();
        const get = vi.spyOn(h.sheets, 'get'); const frames = vi.spyOn(h.sheets, 'frameNames');
        // These are real service methods; the only controlled boundary is Phaser's loader.
        await h.show();
        await vi.waitFor(() => expect(h.load.atlas).toHaveBeenCalled());
        expect(get).toHaveBeenCalledWith('bg', 'Snow.16');
        expect(h.backdrop.ambienceDiagnostics()?.state).toBe('loading');
        setReducedMotionOverride(true);
        h.events.emit('shutdown');
        h.load.emit(state === 'error' ? 'loaderror' : 'complete', { key: 'sheet:bg:Snow.16' });
        await vi.waitFor(() => expect(h.load.listenerCount('complete')).toBe(0));
        expect(frames).not.toHaveBeenCalled(); expect(h.sprites).toHaveLength(1); expect(h.keys.size).toBe(0);
    });

    it.each(['error', 'late'])('keeps combat independent of %s pixel decode and closes late bitmaps', async mode => {
        let finish!: (value: object) => void; const close = vi.fn();
        vi.stubGlobal('fetch', vi.fn(async (path: string) => path.endsWith('.json')
            ? { ok: true, json: async () => wet } : { ok: true, blob: async () => new Blob() }));
        vi.stubGlobal('createImageBitmap', vi.fn(() => mode === 'error' ? Promise.reject(new Error('decode')) : new Promise(resolve => { finish = resolve; })));
        const h = harness(); await h.show();
        await vi.waitFor(() => expect(createImageBitmap).toHaveBeenCalled());
        if (mode === 'late') {
            h.backdrop.destroy(); finish({ ...painting, close });
            await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
        } else {
            await vi.waitFor(() => expect(h.backdrop.ambienceDiagnostics()?.state).toBe('failed'));
            expect(h.floor.visible).toBe(false); h.backdrop.destroy();
        }
        expect(h.sprites).toHaveLength(1); expect(h.keys.size).toBe(0);
    });
});

const method = (name: string) => (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];
describe('boss floor scene ownership', () => {
    it('reaches turn setup while decorative sidecars never settle', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => { /* controlled pending sidecar */ })));
        const h = harness();
        const initTurnSystem = vi.fn();
        const processGenerationResult = vi.fn();
        vi.spyOn(SimpleDungeonRenderer.prototype, 'renderTiles').mockImplementation(() => { /* tile rendering is covered separately */ });
        Object.assign(h.scene.add, { container: () => ({}) });
        const context = Object.assign(h.scene, {
            run: { isPit: () => false, dungeon: () => ({ id: 'mt-blaze', themeTags: ['fire'], boss: { count: 1 } }), enterBossFloor: vi.fn(), isActive: () => true, dl: () => 12 },
            fadeToBlack: vi.fn(), beginFloorEntry: vi.fn(), musicService: { preload: vi.fn() },
            floorSync: { hostCarryEscorts: vi.fn() }, captureCarryOver: vi.fn(), cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            testApi: { registerBossArenaAmbienceReader: vi.fn() },
            carryTreasuresOut: vi.fn(), clearBazaarStalls: vi.fn(), children: { list: [] }, dungeonLoader: { atlasKey: () => 'tiles' },
            sheetLoader: h.sheets, assetService: { getAssetUrl: url },
            dungeonState: { setMoneyLevel: vi.fn(), processGenerationResult },
            dungeonTurnStore: { floorNumber: () => 1, advanceFloor: vi.fn(), resetForNewFloor: vi.fn() },
            resolveMpSpawn: (x: number, y: number) => ({ x, y }), spawnLeader: vi.fn(), followLeader: vi.fn(), initTurnSystem,
        });
        // The context plays the whole host, its own Phaser stage included.
        await new BossFloor(Object.assign(context, { stage: context }) as unknown as BossFloorHost).enterBossFloor();
        expect(initTurnSystem).toHaveBeenCalledOnce();
        // The arena's loot key is the floor after the last regular one, in
        // the run's theme and band (docs/audit/loot-pool-sources.md §8).
        expect(processGenerationResult).toHaveBeenCalledWith(expect.anything(), floorLootKey({
            themeTags: ['fire'], dungeonId: 'mt-blaze', dungeonLevel: 12, floor: 2,
        }));
        const backdrop = (context as unknown as { bossBackdrop: BossArenaBackdrop }).bossBackdrop;
        expect(backdrop.ambienceDiagnostics()?.state).toBe('loading');
        backdrop.destroy(); h.backdrop.destroy();
    });

    it('preserves one live owner during leader cleanup and retires it on floor cleanup', async () => {
        sidecar(); const h = harness(); await h.show();
        await vi.waitFor(() => expect(h.backdrop.ambienceDiagnostics()?.state).toBe('ready'));
        const context = {
            bossBackdrop: h.backdrop, closeSparResult: vi.fn(), retireLeavingQuestion: vi.fn(), clearStairsVote: vi.fn(), refundUnsentItems: vi.fn(), floorSync: { stopFloor: vi.fn() },
            destroyGhosts: vi.fn(), enemies: [], testApi: { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader: vi.fn() },
            clearShopCarpet: vi.fn(), clearBazaarStallSprites: vi.fn(), clearFloorMissionStaging: vi.fn(),
        };
        const count = h.sprites.length;
        method('cleanupTurnSystem').call(context, false, true);
        expect(context.bossBackdrop).toBe(h.backdrop);
        expect(h.events.listenerCount('update')).toBe(1); expect(h.sprites).toHaveLength(count);
        method('cleanupTurnSystem').call(context);
        method('cleanupTurnSystem').call(context);
        expect(h.keys.size).toBe(0); expect(h.events.eventNames()).toEqual([]);
        expect(h.floor.visible).toBe(true); expect(h.hidden.setVisible).not.toHaveBeenCalled();
    });

    // The claim the e2e used to make by leaving, resuming and jumping back to
    // the boss floor: a second entry is a NEW owner, never the old one reused,
    // and the test API reads the new one.
    it('gives a re-entered boss floor a fresh owner with the same presentation, and retires the old one', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => { /* controlled pending sidecar */ })));
        const h = harness();
        vi.spyOn(SimpleDungeonRenderer.prototype, 'renderTiles').mockImplementation(() => { /* tile rendering is covered separately */ });
        vi.spyOn(SimpleDungeonRenderer.prototype, 'destroy').mockImplementation(() => { /* the second entry replaces the first renderer */ });
        Object.assign(h.scene.add, { container: () => ({}) });
        let reader: (() => BossArenaBackdropObservation | null) | undefined;
        const context = Object.assign(h.scene, {
            run: { isPit: () => false, dungeon: () => ({ id: 'mt-blaze', themeTags: ['fire'], boss: { count: 1 } }), enterBossFloor: vi.fn(), isActive: () => true, dl: () => 12 },
            fadeToBlack: vi.fn(), beginFloorEntry: vi.fn(), musicService: { preload: vi.fn() },
            floorSync: { hostCarryEscorts: vi.fn(), stopFloor: vi.fn() }, captureCarryOver: vi.fn(),
            testApi: { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader: vi.fn((next?: () => BossArenaBackdropObservation | null) => { reader = next; }) },
            closeSparResult: vi.fn(), retireLeavingQuestion: vi.fn(), clearStairsVote: vi.fn(), refundUnsentItems: vi.fn(), destroyGhosts: vi.fn(), enemies: [],
            clearShopCarpet: vi.fn(), clearBazaarStallSprites: vi.fn(), clearFloorMissionStaging: vi.fn(),
            carryTreasuresOut: vi.fn(), clearBazaarStalls: vi.fn(), children: { list: [] }, dungeonLoader: { atlasKey: () => 'tiles' },
            sheetLoader: h.sheets, assetService: { getAssetUrl: url },
            dungeonState: { setMoneyLevel: vi.fn(), processGenerationResult: vi.fn() },
            dungeonTurnStore: { floorNumber: () => 1, advanceFloor: vi.fn(), resetForNewFloor: vi.fn() },
            resolveMpSpawn: (x: number, y: number) => ({ x, y }), spawnLeader: vi.fn(), followLeader: vi.fn(), initTurnSystem: vi.fn(),
        });
        // The scene's own teardown and observation, so re-entry runs the real retire path.
        Object.assign(context, {
            cleanupTurnSystem: (...args: unknown[]) => method('cleanupTurnSystem').call(context, ...args),
            bossArenaAmbienceObservation: () => method('bossArenaAmbienceObservation').call(context),
        });
        const floor = new BossFloor(Object.assign(context, { stage: context }) as unknown as BossFloorHost);
        await floor.enterBossFloor();
        const owner = () => (context as unknown as { bossBackdrop: BossArenaBackdrop }).bossBackdrop;
        const first = owner();
        const entered = reader!()!;
        expect(entered).toMatchObject({ slug: 'mt-blaze', presentation: { crop: { x: 0, y: 0, width: 536, height: 480 } } });

        await floor.enterBossFloor();
        const second = owner();
        expect(second).not.toBe(first);
        expect(first.observation()).toMatchObject({ ownerId: entered.ownerId, state: 'destroyed', objects: [] });
        const reentered = reader!()!;
        expect(reentered).toMatchObject({ slug: 'mt-blaze', presentation: entered.presentation });
        expect([reentered.ownerId, reentered.generation]).not.toEqual([entered.ownerId, entered.generation]);
        expect(reentered.ownerId).not.toBe(entered.ownerId);

        method('cleanupTurnSystem').call(context);
        expect(reader).toBeUndefined();
        expect(second.observation().state).toBe('destroyed');
        h.backdrop.destroy();
    });
});
